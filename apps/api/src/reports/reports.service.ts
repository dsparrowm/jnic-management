import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  ReportStatus as PrismaReportStatus,
  SummaryScopeType as PrismaSummaryScopeType,
} from "@repo/database";
import {
  ReportStatus,
  Role,
  NotificationType,
  SummaryScopeType,
  canSubmitWeeklyReports,
  computeWeekOf,
  formatWeekChartLabel,
  getBranchSubmissionState,
  listWeekRange,
  parseReportDate,
  formatReportDate,
  formatWeekEndingLabel,
  shiftWeekOf,
  resolveNoServiceNote,
} from "@repo/types";
import { isRollupVisibleToUpstream, toRollupView } from "./rollup.mapper";
import { AuthUser } from "../common/auth.types";
import {
  districtSeatId,
  regionalSeatId,
  seatRoles,
  stateSeatId,
  zonalSeatId,
} from "../common/scope-seats";
import { EmailService } from "../email/email.service";
import { PushNotificationsService } from "../notifications/push-notifications.service";
import { getWebAppUrl } from "../common/web-origin";
import { PrismaService } from "../prisma/prisma.service";
import { ListWeeklyReportsDto } from "./dto/list-weekly-reports.dto";
import { UpdateWeeklyReportDto } from "./dto/update-weekly-report.dto";
import { CreateWeeklyReportDto } from "./dto/weekly-report.dto";
import { CreateFeedbackDto } from "./dto/create-feedback.dto";
import { toFeedbackView } from "./feedback.mapper";
import { toWeeklyReportView, weeklyReportInclude } from "./reports.mapper";

const HQ_VIEW_ROLES = new Set<Role>([Role.SENIOR_PASTOR, Role.RESIDENT_PASTOR]);
const FEEDBACK_ROLES = new Set<Role>([
  Role.DISTRICT_PASTOR,
  Role.ZONAL_PASTOR,
  Role.STATE_PASTOR,
  Role.REGIONAL_PASTOR,
  Role.SENIOR_PASTOR,
  Role.RESIDENT_PASTOR,
]);

type WeeklyReportWithRelations = Prisma.WeeklyReportGetPayload<{
  include: typeof weeklyReportInclude;
}>;

type BranchRow = {
  branch: { id: string; name: string };
  report: ReturnType<typeof toWeeklyReportView> | null;
  submissionState: ReturnType<typeof getBranchSubmissionState>;
  missed: boolean;
};

type CountSummary = {
  total: number;
  submitted: number;
  missed: number;
  pending: number;
};

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly pushService: PushNotificationsService,
  ) {}

  private assertWeeklyReportSubmitter(user: AuthUser): string {
    if (!canSubmitWeeklyReports(user.role, user.branchId)) {
      throw new ForbiddenException("Insufficient permissions");
    }
    return user.branchId!;
  }

  private assertZonalPastor(user: AuthUser): string {
    const seat = zonalSeatId(user);
    if (!seat) {
      throw new ForbiddenException("Insufficient permissions");
    }
    return seat;
  }

  private assertStatePastor(user: AuthUser): string {
    const seat = stateSeatId(user);
    if (!seat) {
      throw new ForbiddenException("Insufficient permissions");
    }
    return seat;
  }

  private async scopeHasActivePastor(
    where: { districtId?: string; zoneId?: string; stateId?: string; regionId?: string },
    role: Role,
  ): Promise<boolean> {
    // Acting seats count too: a regional pastor carrying a stateId mans that state.
    const count = await this.prisma.user.count({
      where: { role: { in: seatRoles(role) }, status: "ACTIVE", ...where },
    });
    return count > 0;
  }

  private assertDistrictPastor(user: AuthUser): string {
    const seat = districtSeatId(user);
    if (!seat) {
      throw new ForbiddenException("Insufficient permissions");
    }
    return seat;
  }

  private assertRegionalPastor(user: AuthUser): string {
    const seat = regionalSeatId(user);
    if (!seat) {
      throw new ForbiddenException("Insufficient permissions");
    }
    return seat;
  }

  private assertHqViewer(user: AuthUser): void {
    if (!HQ_VIEW_ROLES.has(user.role)) {
      throw new ForbiddenException("Insufficient permissions");
    }
  }

  private buildBranchScope(user: AuthUser): Prisma.WeeklyReportWhereInput {
    const branchId = this.assertWeeklyReportSubmitter(user);
    return { branchId };
  }

  private async getRollup(scopeType: SummaryScopeType, scopeId: string, weekOf: Date) {
    return this.prisma.hierarchyWeeklyRollup.findUnique({
      where: {
        scopeType_scopeId_weekOf: {
          scopeType: scopeType as PrismaSummaryScopeType,
          scopeId,
          weekOf,
        },
      },
    });
  }

  private async markRollupStaleIfForwarded(
    scopeType: SummaryScopeType,
    scopeId: string,
    weekOf: Date,
  ): Promise<void> {
    const rollup = await this.getRollup(scopeType, scopeId, weekOf);
    if (rollup?.status === "FORWARDED") {
      await this.prisma.hierarchyWeeklyRollup.update({
        where: { id: rollup.id },
        data: { status: "STALE" },
      });
    }
  }

  private async assertCanViewReport(
    user: AuthUser,
    report: WeeklyReportWithRelations,
  ): Promise<void> {
    if (user.branchId && report.branchId === user.branchId) {
      return;
    }

    if (user.role === Role.BRANCH_PASTOR) {
      throw new ForbiddenException("Insufficient permissions");
    }

    // Seat-match ordering: a dual-seated user (e.g. regional pastor also
    // carrying a stateId) takes the seat that matches this report's scope.
    const districtSeat = districtSeatId(user);
    if (districtSeat && report.branch.districtId === districtSeat) {
      return;
    }

    const zonalSeat = zonalSeatId(user);
    if (zonalSeat && report.branch.zoneId === zonalSeat) {
      if (report.branch.districtId) {
        const districtManned = await this.scopeHasActivePastor(
          { districtId: report.branch.districtId },
          Role.DISTRICT_PASTOR,
        );
        if (districtManned) {
          const districtRollup = await this.getRollup(
            SummaryScopeType.DISTRICT,
            report.branch.districtId,
            report.weekOf,
          );
          if (!isRollupVisibleToUpstream(districtRollup)) {
            throw new ForbiddenException(
              "Branch report is not yet available — district has not forwarded",
            );
          }
        }
      }
      return;
    }

    const stateSeat = stateSeatId(user);
    if (stateSeat && report.branch.stateId === stateSeat) {
      if (!report.branch.zoneId) {
        return;
      }
      const zoneManned = await this.scopeHasActivePastor(
        { zoneId: report.branch.zoneId },
        Role.ZONAL_PASTOR,
      );
      if (!zoneManned) {
        return;
      }
      const zoneRollup = await this.getRollup(
        SummaryScopeType.ZONE,
        report.branch.zoneId,
        report.weekOf,
      );
      if (!isRollupVisibleToUpstream(zoneRollup)) {
        throw new ForbiddenException(
          "Branch report is not yet available — zone has not forwarded",
        );
      }
      return;
    }

    const regionalSeat = regionalSeatId(user);
    if (regionalSeat) {
      const state = await this.prisma.state.findUnique({
        where: { id: report.branch.stateId },
        select: { regionId: true },
      });
      if (state?.regionId !== regionalSeat) {
        throw new ForbiddenException("Insufficient permissions");
      }
      const stateManned = await this.scopeHasActivePastor(
        { stateId: report.branch.stateId },
        Role.STATE_PASTOR,
      );
      if (!stateManned) {
        return;
      }
      const stateRollup = await this.getRollup(
        SummaryScopeType.STATE,
        report.branch.stateId,
        report.weekOf,
      );
      if (!isRollupVisibleToUpstream(stateRollup)) {
        throw new ForbiddenException(
          "Branch report is not yet available — state has not forwarded",
        );
      }
      return;
    }

    if (HQ_VIEW_ROLES.has(user.role)) {
      return;
    }

    throw new ForbiddenException("Insufficient permissions");
  }

  private assertCanLeaveFeedback(user: AuthUser): void {
    if (!FEEDBACK_ROLES.has(user.role)) {
      throw new ForbiddenException("Insufficient permissions");
    }
  }

  private async getReportForAccess(
    user: AuthUser,
    reportId: string,
  ): Promise<WeeklyReportWithRelations> {
    const report = await this.prisma.weeklyReport.findUnique({
      where: { id: reportId },
      include: weeklyReportInclude,
    });
    if (!report) {
      throw new NotFoundException("Report not found");
    }
    await this.assertCanViewReport(user, report);
    return report;
  }

  private async notifyRollupForwarded(
    recipients: { id: string }[],
    scopeLabel: string,
    weekOf: string,
    fromName: string,
  ): Promise<void> {
    const weekLabel = formatWeekEndingLabel(weekOf);
    const title = `${scopeLabel} report forwarded`;
    const body = `${fromName} forwarded the weekly report for week ending ${weekLabel}.`;
    await Promise.all(
      recipients.map((recipient) =>
        this.prisma.notification.create({
          data: {
            userId: recipient.id,
            type: NotificationType.ROLLUP_FORWARDED,
            title,
            body,
            metadata: { weekOf, scopeLabel },
          },
        }),
      ),
    );
    await this.pushService.sendToUsers(
      recipients.map((recipient) => recipient.id),
      title,
      body,
      { weekOf, scopeLabel },
    );
  }

  private sumAttendance(reports: WeeklyReportWithRelations[]) {
    return reports.reduce(
      (totals, report) => {
        if (!report.attendance) return totals;
        return {
          adultCount: totals.adultCount + report.attendance.adultCount,
          menCount: totals.menCount + report.attendance.menCount,
          womenCount: totals.womenCount + report.attendance.womenCount,
          youthCount: totals.youthCount + report.attendance.youthCount,
          midweekAttendance: totals.midweekAttendance + report.attendance.midweekAttendance,
          firstTimeVisitors: totals.firstTimeVisitors + report.attendance.firstTimeVisitors,
          newConverts: totals.newConverts + report.attendance.newConverts,
          followUpVisits: totals.followUpVisits + report.attendance.followUpVisits,
          unitsActive: totals.unitsActive + report.attendance.unitsActive,
          outreachHeld: totals.outreachHeld + report.attendance.outreachHeld,
          teenageCount: totals.teenageCount + report.attendance.teenageCount,
          childrenCount: totals.childrenCount + report.attendance.childrenCount,
        };
      },
      {
        adultCount: 0,
        teenageCount: 0,
        childrenCount: 0,
        menCount: 0,
        womenCount: 0,
        youthCount: 0,
        midweekAttendance: 0,
        firstTimeVisitors: 0,
        newConverts: 0,
        followUpVisits: 0,
        unitsActive: 0,
        outreachHeld: 0,
      },
    );
  }

  private sumFinance(reports: WeeklyReportWithRelations[]) {
    return reports.reduce(
      (totals, report) => {
        if (!report.finance) return totals;
        return {
          tithe: totals.tithe + Number(report.finance.tithe),
          offering: totals.offering + Number(report.finance.offering),
          other: totals.other + Number(report.finance.other),
          currency: report.finance.currency,
        };
      },
      { tithe: 0, offering: 0, other: 0, currency: "NGN" },
    );
  }

  private buildBranchRows(
    branches: { id: string; name: string }[],
    reports: WeeklyReportWithRelations[],
    weekOf: string,
  ): BranchRow[] {
    const reportByBranchId = new Map(reports.map((report) => [report.branchId, report]));

    return branches.map((branch) => {
      const report = reportByBranchId.get(branch.id);
      const submissionState = getBranchSubmissionState(weekOf, Boolean(report));

      return {
        branch: { id: branch.id, name: branch.name },
        report: report ? toWeeklyReportView(report) : null,
        submissionState,
        missed: submissionState === "MISSED",
      };
    });
  }

  private countSummary(rows: BranchRow[]): CountSummary {
    const submitted = rows.filter((row) => row.report).length;
    const missed = rows.filter((row) => row.missed).length;
    return {
      total: rows.length,
      submitted,
      missed,
      pending: rows.length - submitted - missed,
    };
  }

  async createWeeklyReport(user: AuthUser, dto: CreateWeeklyReportDto) {
    const branchId = this.assertWeeklyReportSubmitter(user);
    const serviceDate = parseReportDate(dto.serviceDate);
    const weekOf = parseReportDate(computeWeekOf(dto.serviceDate));
    const currency = dto.currency ?? "NGN";
    const resolvedNote = resolveNoServiceNote(
      {
        menCount: dto.menCount,
        womenCount: dto.womenCount,
        youthCount: dto.youthCount,
        childrenCount: dto.childrenCount,
        midweekAttendance: dto.midweekAttendance ?? 0,
        tithe: dto.tithe,
        offering: dto.offering,
        other: dto.other,
      },
      dto.noServiceNote,
    );
    if (resolvedNote.error) {
      throw new BadRequestException(resolvedNote.error);
    }

    const existing = await this.prisma.weeklyReport.findUnique({
      where: { branchId_weekOf: { branchId, weekOf } },
    });
    if (existing) {
      throw new ConflictException("A report already exists for this week");
    }

    const report = await this.prisma.$transaction(async (tx) => {
      const created = await tx.weeklyReport.create({
        data: {
          branchId,
          serviceDate,
          weekOf,
          status: PrismaReportStatus.SUBMITTED,
          submittedById: user.id,
          noServiceNote: resolvedNote.note,
          pastoralIssues: dto.pastoralIssues?.trim() || null,
          prayerRequests: dto.prayerRequests?.trim() || null,
          nextWeekPlans: dto.nextWeekPlans?.trim() || null,
        },
      });

      await tx.attendance.create({
        data: {
          reportId: created.id,
          menCount: dto.menCount,
          womenCount: dto.womenCount,
          youthCount: dto.youthCount,
          childrenCount: dto.childrenCount,
          midweekAttendance: dto.midweekAttendance ?? 0,
          firstTimeVisitors: dto.firstTimeVisitors ?? 0,
          newConverts: dto.newConverts ?? 0,
          followUpVisits: dto.followUpVisits ?? 0,
          unitsActive: dto.unitsActive ?? (dto.activeUnitIds?.length ?? 0),
          activeUnitIds: dto.activeUnitIds ?? undefined,
          outreachHeld: dto.outreachHeld ?? 0,
        },
      });

      await tx.finance.create({
        data: {
          reportId: created.id,
          tithe: dto.tithe,
          offering: dto.offering,
          other: dto.other,
          currency,
        },
      });

      return tx.weeklyReport.findUniqueOrThrow({
        where: { id: created.id },
        include: weeklyReportInclude,
      });
    });

    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { zoneId: true, stateId: true, districtId: true },
    });
    if (branch) {
      if (branch.districtId) {
        await this.markRollupStaleIfForwarded(
          SummaryScopeType.DISTRICT,
          branch.districtId,
          weekOf,
        );
      }
      if (branch.zoneId) {
        await this.markRollupStaleIfForwarded(SummaryScopeType.ZONE, branch.zoneId, weekOf);
      }
      await this.markRollupStaleIfForwarded(
        SummaryScopeType.STATE,
        branch.stateId,
        weekOf,
      );
    }

    return toWeeklyReportView(report, { editableForUserId: user.id });
  }

  async updateWeeklyReport(user: AuthUser, reportId: string, dto: UpdateWeeklyReportDto) {
    this.assertWeeklyReportSubmitter(user);

    const report = await this.prisma.weeklyReport.findUnique({
      where: { id: reportId },
      include: weeklyReportInclude,
    });
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    if (report.branchId !== user.branchId) {
      throw new ForbiddenException("Insufficient permissions");
    }
    if (report.submittedById !== user.id) {
      throw new ForbiddenException("Only the original submitter can edit this report");
    }
    if (report.status !== ReportStatus.SUBMITTED) {
      throw new BadRequestException("Report is locked after zone forward");
    }

    const serviceDate = dto.serviceDate ? parseReportDate(dto.serviceDate) : undefined;
    const weekOf = dto.serviceDate
      ? parseReportDate(computeWeekOf(dto.serviceDate))
      : undefined;

    if (weekOf && weekOf.getTime() !== report.weekOf.getTime()) {
      const conflict = await this.prisma.weeklyReport.findUnique({
        where: {
          branchId_weekOf: { branchId: report.branchId, weekOf },
        },
      });
      if (conflict && conflict.id !== report.id) {
        throw new ConflictException("A report already exists for that week");
      }
    }

    const nextTotals = {
      menCount: dto.menCount ?? report.attendance?.menCount ?? 0,
      womenCount: dto.womenCount ?? report.attendance?.womenCount ?? 0,
      youthCount: dto.youthCount ?? report.attendance?.youthCount ?? 0,
      childrenCount: dto.childrenCount ?? report.attendance?.childrenCount ?? 0,
      midweekAttendance:
        dto.midweekAttendance ?? report.attendance?.midweekAttendance ?? 0,
      tithe: dto.tithe ?? Number(report.finance?.tithe ?? 0),
      offering: dto.offering ?? Number(report.finance?.offering ?? 0),
      other: dto.other ?? Number(report.finance?.other ?? 0),
    };
    const resolvedNote = resolveNoServiceNote(
      nextTotals,
      dto.noServiceNote !== undefined ? dto.noServiceNote : report.noServiceNote,
    );
    if (resolvedNote.error) {
      throw new BadRequestException(resolvedNote.error);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.weeklyReport.update({
        where: { id: reportId },
        data: {
          ...(serviceDate ? { serviceDate } : {}),
          ...(weekOf ? { weekOf } : {}),
          noServiceNote: resolvedNote.note,
          ...(dto.pastoralIssues !== undefined
            ? { pastoralIssues: dto.pastoralIssues?.trim() || null }
            : {}),
          ...(dto.prayerRequests !== undefined
            ? { prayerRequests: dto.prayerRequests?.trim() || null }
            : {}),
          ...(dto.nextWeekPlans !== undefined
            ? { nextWeekPlans: dto.nextWeekPlans?.trim() || null }
            : {}),
        },
      });

      const attendancePatch = {
        menCount: dto.menCount,
        womenCount: dto.womenCount,
        youthCount: dto.youthCount,
        childrenCount: dto.childrenCount,
        midweekAttendance: dto.midweekAttendance,
        firstTimeVisitors: dto.firstTimeVisitors,
        newConverts: dto.newConverts,
        followUpVisits: dto.followUpVisits,
        unitsActive: dto.unitsActive ?? (dto.activeUnitIds ? dto.activeUnitIds.length : undefined),
        activeUnitIds: dto.activeUnitIds ?? undefined,
        outreachHeld: dto.outreachHeld,
      };
      if (Object.values(attendancePatch).some((v) => v !== undefined)) {
        await tx.attendance.update({
          where: { reportId },
          data: Object.fromEntries(
            Object.entries(attendancePatch).filter(([, v]) => v !== undefined),
          ),
        });
      }

      if (
        dto.tithe !== undefined ||
        dto.offering !== undefined ||
        dto.other !== undefined ||
        dto.currency !== undefined
      ) {
        await tx.finance.update({
          where: { reportId },
          data: {
            ...(dto.tithe !== undefined ? { tithe: dto.tithe } : {}),
            ...(dto.offering !== undefined ? { offering: dto.offering } : {}),
            ...(dto.other !== undefined ? { other: dto.other } : {}),
            ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          },
        });
      }

      return tx.weeklyReport.findUniqueOrThrow({
        where: { id: reportId },
        include: weeklyReportInclude,
      });
    });

    return toWeeklyReportView(updated, { editableForUserId: user.id });
  }

  async listWeeklyReports(user: AuthUser, dto: ListWeeklyReportsDto) {
    const where = this.buildBranchScope(user);
    const page = dto.page ?? 1;
    const perPage = dto.perPage ?? 20;

    if (dto.weekOf) {
      where.weekOf = parseReportDate(dto.weekOf);
    }

    const [items, total] = await Promise.all([
      this.prisma.weeklyReport.findMany({
        where,
        include: weeklyReportInclude,
        orderBy: { weekOf: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
      this.prisma.weeklyReport.count({ where }),
    ]);

    return {
      items: items.map((report) => toWeeklyReportView(report, { editableForUserId: user.id })),
      total,
      page,
      perPage,
    };
  }

  async getBranchPastorInsights(user: AuthUser, weekOf: string, weeks: number) {
    if (!canSubmitWeeklyReports(user.role, user.branchId)) {
      return null;
    }

    const branchId = user.branchId!;
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      include: {
        state: { select: { id: true, name: true } },
        zone: {
          include: {
            state: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!branch) {
      throw new NotFoundException("Branch not found");
    }

    const weekRange = listWeekRange(weekOf, weeks);
    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        branchId,
        weekOf: { in: weekRange.map((weekKey) => parseReportDate(weekKey)) },
      },
      include: weeklyReportInclude,
    });

    const reportByWeek = new Map(
      reports.map((report) => [formatReportDate(report.weekOf), report]),
    );

    const attendanceTrend = weekRange.map((weekKey) => {
      const report = reportByWeek.get(weekKey);
      const adultCount = report?.attendance?.adultCount ?? 0;
      const teenageCount = report?.attendance?.teenageCount ?? 0;
      const childrenCount = report?.attendance?.childrenCount ?? 0;
      const menCount = report?.attendance?.menCount ?? 0;
      const womenCount = report?.attendance?.womenCount ?? 0;
      const youthCount = report?.attendance?.youthCount ?? 0;

      return {
        weekOf: weekKey,
        weekLabel: formatWeekChartLabel(weekKey),
        adultCount,
        teenageCount,
        childrenCount,
        menCount,
        womenCount,
        youthCount,
        total: adultCount + teenageCount + childrenCount + menCount + womenCount + youthCount,
      };
    });

    const currentReport = reportByWeek.get(weekOf);
    const reportView = currentReport
      ? toWeeklyReportView(currentReport, { editableForUserId: user.id })
      : null;

    return {
      branch: {
        id: branch.id,
        name: branch.name,
        zoneName: branch.zone?.name ?? null,
        stateName: branch.state?.name ?? branch.zone?.state?.name ?? null,
      },
      thisWeek: {
        weekOf,
        weekLabel: formatWeekEndingLabel(weekOf),
        report: reportView
          ? {
              id: reportView.id,
              status: reportView.status,
              editable: reportView.editable,
              attendance: reportView.attendance,
              finance: reportView.finance,
            }
          : null,
        submissionState: getBranchSubmissionState(weekOf, Boolean(currentReport)),
      },
      attendanceTrend,
    };
  }

  async getZonePastorInsights(user: AuthUser, weekOf: string, weeks: number) {
    const zoneId = zonalSeatId(user);
    if (!zoneId) {
      return null;
    }

    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId },
      include: { branches: true },
    });
    if (!zone) {
      throw new NotFoundException("Zone not found");
    }

    const branchIds = zone.branches.map((branch) => branch.id);
    const weekRange = listWeekRange(weekOf, weeks);
    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        branchId: { in: branchIds },
        weekOf: { in: weekRange.map((weekKey) => parseReportDate(weekKey)) },
      },
      include: weeklyReportInclude,
    });

    const reportsByWeek = new Map<string, typeof reports>();
    for (const report of reports) {
      const weekKey = formatReportDate(report.weekOf);
      const existing = reportsByWeek.get(weekKey) ?? [];
      existing.push(report);
      reportsByWeek.set(weekKey, existing);
    }

    const attendanceTrend = weekRange.map((weekKey) => {
      const weekReports = reportsByWeek.get(weekKey) ?? [];
      const attendance = this.sumAttendance(weekReports);
      const total =
        attendance.adultCount +
        attendance.teenageCount +
        attendance.childrenCount +
        attendance.menCount +
        attendance.womenCount +
        attendance.youthCount;

      return {
        weekOf: weekKey,
        weekLabel: formatWeekChartLabel(weekKey),
        adultCount: attendance.adultCount,
        teenageCount: attendance.teenageCount,
        childrenCount: attendance.childrenCount,
        menCount: attendance.menCount,
        womenCount: attendance.womenCount,
        youthCount: attendance.youthCount,
        total,
      };
    });

    return { attendanceTrend };
  }

  async getStatePastorInsights(user: AuthUser, weekOf: string, weeks: number) {
    const stateId = stateSeatId(user);
    if (!stateId) {
      return null;
    }

    const state = await this.prisma.state.findUnique({
      where: { id: stateId },
      include: { zones: { include: { branches: true } } },
    });
    if (!state) {
      throw new NotFoundException("State not found");
    }

    const unzoned = await this.prisma.branch.findMany({
      where: { stateId: state.id, zoneId: null },
      select: { id: true },
    });
    const zoneIds = state.zones.map((zone) => zone.id);
    const branchIds = [
      ...state.zones.flatMap((zone) => zone.branches.map((branch) => branch.id)),
      ...unzoned.map((branch) => branch.id),
    ];
    const weekRange = listWeekRange(weekOf, weeks);
    const weekDates = weekRange.map((weekKey) => parseReportDate(weekKey));

    const [reports, rollups] =
      branchIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.prisma.weeklyReport.findMany({
              where: {
                branchId: { in: branchIds },
                weekOf: { in: weekDates },
              },
              include: weeklyReportInclude,
            }),
            this.prisma.hierarchyWeeklyRollup.findMany({
              where: {
                scopeType: PrismaSummaryScopeType.ZONE,
                scopeId: { in: zoneIds },
                weekOf: { in: weekDates },
              },
            }),
          ]);

    const rollupByWeekAndZone = new Map(
      rollups.map((rollup) => [
        `${formatReportDate(rollup.weekOf)}:${rollup.scopeId}`,
        rollup,
      ]),
    );

    const attendanceTrend = weekRange.map((weekKey) => {
      const weekReports = reports.filter((report) => {
        if (formatReportDate(report.weekOf) !== weekKey) return false;
        if (!report.branch.zoneId) return true;
        const rollup =
          rollupByWeekAndZone.get(`${weekKey}:${report.branch.zoneId}`) ?? null;
        return isRollupVisibleToUpstream(rollup);
      });
      const attendance = this.sumAttendance(weekReports);
      const total =
        attendance.adultCount +
        attendance.teenageCount +
        attendance.childrenCount +
        attendance.menCount +
        attendance.womenCount +
        attendance.youthCount;

      return {
        weekOf: weekKey,
        weekLabel: formatWeekChartLabel(weekKey),
        adultCount: attendance.adultCount,
        teenageCount: attendance.teenageCount,
        childrenCount: attendance.childrenCount,
        menCount: attendance.menCount,
        womenCount: attendance.womenCount,
        youthCount: attendance.youthCount,
        total,
      };
    });

    return { attendanceTrend };
  }

  async getRegionalPastorInsights(user: AuthUser, weekOf: string, weeks: number) {
    const regionId = regionalSeatId(user);
    if (!regionId) {
      return null;
    }

    const region = await this.prisma.region.findUnique({
      where: { id: regionId },
      include: { states: { include: { zones: { include: { branches: true } } } } },
    });
    if (!region) {
      throw new NotFoundException("Region not found");
    }

    const unzoned = await this.prisma.branch.findMany({
      where: { state: { regionId: region.id }, zoneId: null },
      select: { id: true },
    });
    const stateIds = region.states.map((state) => state.id);
    const mannedStateIds = new Set(
      (
        await this.prisma.user.findMany({
          where: {
            role: { in: seatRoles(Role.STATE_PASTOR) },
            status: "ACTIVE",
            stateId: { in: stateIds },
          },
          select: { stateId: true },
        })
      ).map((u) => u.stateId),
    );
    const branchIds = [
      ...region.states.flatMap((state) =>
        state.zones.flatMap((zone) => zone.branches.map((branch) => branch.id)),
      ),
      ...unzoned.map((branch) => branch.id),
    ];
    const weekRange = listWeekRange(weekOf, weeks);
    const weekDates = weekRange.map((weekKey) => parseReportDate(weekKey));

    const [reports, rollups] =
      branchIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.prisma.weeklyReport.findMany({
              where: {
                branchId: { in: branchIds },
                weekOf: { in: weekDates },
              },
              include: weeklyReportInclude,
            }),
            this.prisma.hierarchyWeeklyRollup.findMany({
              where: {
                scopeType: PrismaSummaryScopeType.STATE,
                scopeId: { in: stateIds },
                weekOf: { in: weekDates },
              },
            }),
          ]);

    const rollupByWeekAndState = new Map(
      rollups.map((rollup) => [
        `${formatReportDate(rollup.weekOf)}:${rollup.scopeId}`,
        rollup,
      ]),
    );

    const attendanceTrend = weekRange.map((weekKey) => {
      const weekReports = reports.filter((report) => {
        if (formatReportDate(report.weekOf) !== weekKey) return false;
        const rollup =
          rollupByWeekAndState.get(`${weekKey}:${report.branch.stateId}`) ?? null;
        return (
          isRollupVisibleToUpstream(rollup) ||
          !mannedStateIds.has(report.branch.stateId)
        );
      });
      const attendance = this.sumAttendance(weekReports);
      const total =
        attendance.adultCount +
        attendance.teenageCount +
        attendance.childrenCount +
        attendance.menCount +
        attendance.womenCount +
        attendance.youthCount;

      return {
        weekOf: weekKey,
        weekLabel: formatWeekChartLabel(weekKey),
        adultCount: attendance.adultCount,
        teenageCount: attendance.teenageCount,
        childrenCount: attendance.childrenCount,
        menCount: attendance.menCount,
        womenCount: attendance.womenCount,
        youthCount: attendance.youthCount,
        total,
      };
    });

    return { attendanceTrend };
  }

  async getWeeklyReport(user: AuthUser, reportId: string) {
    let report = await this.prisma.weeklyReport.findUnique({
      where: { id: reportId },
      include: weeklyReportInclude,
    });
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    await this.assertCanViewReport(user, report);
    return toWeeklyReportView(report, { editableForUserId: user.id });
  }

  async forwardDistrictReport(user: AuthUser, weekOf: string) {
    const districtId = this.assertDistrictPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const district = await this.prisma.district.findUnique({
      where: { id: districtId },
      include: { branches: true, zone: true },
    });
    if (!district) {
      throw new NotFoundException("District not found");
    }

    const existing = await this.getRollup(SummaryScopeType.DISTRICT, districtId, weekOfDate);
    const nextVersion =
      existing && (existing.status === "FORWARDED" || existing.status === "STALE")
        ? existing.version + 1
        : 1;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.hierarchyWeeklyRollup.upsert({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.DISTRICT,
            scopeId: districtId,
            weekOf: weekOfDate,
          },
        },
        create: {
          scopeType: PrismaSummaryScopeType.DISTRICT,
          scopeId: districtId,
          weekOf: weekOfDate,
          status: "FORWARDED",
          version: 1,
          forwardedAt: now,
          forwardedById: user.id,
        },
        update: {
          status: "FORWARDED",
          version: nextVersion,
          forwardedAt: now,
          forwardedById: user.id,
        },
      });

      await tx.weeklyReport.updateMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: district.branches.map((branch) => branch.id) },
          status: PrismaReportStatus.SUBMITTED,
        },
        data: { status: PrismaReportStatus.DISTRICT_REVIEWED },
      });

      const zoneRollup = await tx.hierarchyWeeklyRollup.findUnique({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.ZONE,
            scopeId: district.zoneId,
            weekOf: weekOfDate,
          },
        },
      });
      if (zoneRollup?.status === "FORWARDED") {
        await tx.hierarchyWeeklyRollup.update({
          where: { id: zoneRollup.id },
          data: { status: "STALE" },
        });
      }
    });

    const zonalPastors = await this.prisma.user.findMany({
      where: { role: Role.ZONAL_PASTOR, zoneId: district.zoneId, status: "ACTIVE" },
      select: { id: true },
    });
    void this.notifyRollupForwarded(zonalPastors, district.name, weekOf, user.name);

    return { forwarded: true };
  }

  async forwardRegionReport(user: AuthUser, weekOf: string) {
    const regionId = this.assertRegionalPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const region = await this.prisma.region.findUnique({
      where: { id: regionId },
      include: { states: { include: { branches: true } } },
    });
    if (!region) {
      throw new NotFoundException("Region not found");
    }

    const existing = await this.getRollup(SummaryScopeType.REGION, regionId, weekOfDate);
    const nextVersion =
      existing && (existing.status === "FORWARDED" || existing.status === "STALE")
        ? existing.version + 1
        : 1;
    const now = new Date();
    const statePastors = await this.prisma.user.findMany({
      where: {
        role: Role.STATE_PASTOR,
        status: "ACTIVE",
        stateId: { in: region.states.map((s) => s.id) },
      },
      select: { stateId: true },
    });
    const mannedStates = new Set(statePastors.map((u) => u.stateId));
    const branchIds = region.states.flatMap((s) => s.branches.map((b) => b.id));
    const unmannedStateBranchIds = region.states
      .filter((s) => !mannedStates.has(s.id))
      .flatMap((s) => s.branches.map((b) => b.id));

    await this.prisma.$transaction(async (tx) => {
      await tx.hierarchyWeeklyRollup.upsert({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.REGION,
            scopeId: regionId,
            weekOf: weekOfDate,
          },
        },
        create: {
          scopeType: PrismaSummaryScopeType.REGION,
          scopeId: regionId,
          weekOf: weekOfDate,
          status: "FORWARDED",
          version: 1,
          forwardedAt: now,
          forwardedById: user.id,
        },
        update: {
          status: "FORWARDED",
          version: nextVersion,
          forwardedAt: now,
          forwardedById: user.id,
        },
      });

      await tx.weeklyReport.updateMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: branchIds },
          OR: [
            { status: PrismaReportStatus.STATE_REVIEWED },
            {
              status: {
                in: [
                  PrismaReportStatus.SUBMITTED,
                  PrismaReportStatus.DISTRICT_REVIEWED,
                  PrismaReportStatus.ZONE_REVIEWED,
                ],
              },
              branchId: { in: unmannedStateBranchIds },
            },
          ],
        },
        data: { status: PrismaReportStatus.REGIONAL_REVIEWED },
      });
    });

    const hqViewers = await this.prisma.user.findMany({
      where: {
        role: { in: [Role.SENIOR_PASTOR, Role.RESIDENT_PASTOR] },
        status: "ACTIVE",
      },
      select: { id: true },
    });
    void this.notifyRollupForwarded(hqViewers, region.name, weekOf, user.name);

    return { forwarded: true };
  }

  async forwardZoneReport(user: AuthUser, weekOf: string) {
    const zoneId = this.assertZonalPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId },
      include: { branches: true, state: true },
    });
    if (!zone) {
      throw new NotFoundException("Zone not found");
    }

    const districtIds = [
      ...new Set(
        zone.branches
          .map((branch) => branch.districtId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const [districtPastors, districtRollups] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          role: Role.DISTRICT_PASTOR,
          status: "ACTIVE",
          districtId: { in: districtIds },
        },
        select: { districtId: true },
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.DISTRICT,
          scopeId: { in: districtIds },
        },
      }),
    ]);
    const mannedDistricts = new Set(districtPastors.map((u) => u.districtId));
    const forwardedDistricts = new Set(
      districtRollups.filter(isRollupVisibleToUpstream).map((r) => r.scopeId),
    );
    // Branches a manned district still holds (not yet forwarded): zone leaves them alone.
    const gatedBranchIds = new Set(
      zone.branches
        .filter(
          (branch) =>
            branch.districtId &&
            mannedDistricts.has(branch.districtId) &&
            !forwardedDistricts.has(branch.districtId),
        )
        .map((branch) => branch.id),
    );

    const existing = await this.getRollup(SummaryScopeType.ZONE, zoneId, weekOfDate);
    const nextVersion =
      existing && (existing.status === "FORWARDED" || existing.status === "STALE")
        ? existing.version + 1
        : 1;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.hierarchyWeeklyRollup.upsert({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.ZONE,
            scopeId: zoneId,
            weekOf: weekOfDate,
          },
        },
        create: {
          scopeType: PrismaSummaryScopeType.ZONE,
          scopeId: zoneId,
          weekOf: weekOfDate,
          status: "FORWARDED",
          version: 1,
          forwardedAt: now,
          forwardedById: user.id,
        },
        update: {
          status: "FORWARDED",
          version: nextVersion,
          forwardedAt: now,
          forwardedById: user.id,
        },
      });

      await tx.weeklyReport.updateMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: zone.branches.map((branch) => branch.id) },
          OR: [
            { status: PrismaReportStatus.DISTRICT_REVIEWED },
            {
              status: PrismaReportStatus.SUBMITTED,
              branchId: { notIn: [...gatedBranchIds] },
            },
          ],
        },
        data: { status: PrismaReportStatus.ZONE_REVIEWED },
      });

      const stateRollup = await tx.hierarchyWeeklyRollup.findUnique({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.STATE,
            scopeId: zone.stateId,
            weekOf: weekOfDate,
          },
        },
      });
      if (stateRollup?.status === "FORWARDED") {
        await tx.hierarchyWeeklyRollup.update({
          where: { id: stateRollup.id },
          data: { status: "STALE" },
        });
      }
    });

    const statePastors = await this.prisma.user.findMany({
      where: { role: Role.STATE_PASTOR, stateId: zone.stateId, status: "ACTIVE" },
      select: { id: true },
    });
    void this.notifyRollupForwarded(
      statePastors,
      zone.name,
      weekOf,
      user.name,
    );

    return this.getZoneSummary(user, weekOf);
  }

  async forwardStateReport(user: AuthUser, weekOf: string) {
    const stateId = this.assertStatePastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const state = await this.prisma.state.findUnique({
      where: { id: stateId },
      include: { zones: { include: { branches: true } }, branches: true },
    });
    if (!state) {
      throw new NotFoundException("State not found");
    }

    const existing = await this.getRollup(SummaryScopeType.STATE, stateId, weekOfDate);
    const nextVersion =
      existing && (existing.status === "FORWARDED" || existing.status === "STALE")
        ? existing.version + 1
        : 1;
    const now = new Date();
    const zonalPastors = await this.prisma.user.findMany({
      where: {
        role: Role.ZONAL_PASTOR,
        status: "ACTIVE",
        zoneId: { in: state.zones.map((zone) => zone.id) },
      },
      select: { zoneId: true },
    });
    const mannedZones = new Set(zonalPastors.map((u) => u.zoneId));
    const unzonedBranchIds = state.branches.filter((b) => !b.zoneId).map((b) => b.id);
    const unmannedZoneBranchIds = state.zones
      .filter((zone) => !mannedZones.has(zone.id))
      .flatMap((zone) => zone.branches.map((branch) => branch.id));
    const branchIds = [
      ...state.zones.flatMap((zone) => zone.branches.map((branch) => branch.id)),
      ...unzonedBranchIds,
    ];

    await this.prisma.$transaction(async (tx) => {
      await tx.hierarchyWeeklyRollup.upsert({
        where: {
          scopeType_scopeId_weekOf: {
            scopeType: PrismaSummaryScopeType.STATE,
            scopeId: stateId,
            weekOf: weekOfDate,
          },
        },
        create: {
          scopeType: PrismaSummaryScopeType.STATE,
          scopeId: stateId,
          weekOf: weekOfDate,
          status: "FORWARDED",
          version: 1,
          forwardedAt: now,
          forwardedById: user.id,
        },
        update: {
          status: "FORWARDED",
          version: nextVersion,
          forwardedAt: now,
          forwardedById: user.id,
        },
      });

      await tx.weeklyReport.updateMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: branchIds },
          OR: [
            {
              status: {
                in: [PrismaReportStatus.ZONE_REVIEWED, PrismaReportStatus.STATE_REVIEWED],
              },
            },
            {
              status: {
                in: [PrismaReportStatus.SUBMITTED, PrismaReportStatus.DISTRICT_REVIEWED],
              },
              branchId: { in: [...unzonedBranchIds, ...unmannedZoneBranchIds] },
            },
          ],
        },
        data: {
          status: state.regionId
            ? PrismaReportStatus.STATE_REVIEWED
            : PrismaReportStatus.HQ_REVIEWED,
        },
      });

      if (state.regionId) {
        const regionRollup = await tx.hierarchyWeeklyRollup.findUnique({
          where: {
            scopeType_scopeId_weekOf: {
              scopeType: PrismaSummaryScopeType.REGION,
              scopeId: state.regionId,
              weekOf: weekOfDate,
            },
          },
        });
        if (regionRollup?.status === "FORWARDED") {
          await tx.hierarchyWeeklyRollup.update({
            where: { id: regionRollup.id },
            data: { status: "STALE" },
          });
        }
      }
    });

    const regionalPastors = state.regionId
      ? await this.prisma.user.findMany({
          where: {
            role: Role.REGIONAL_PASTOR,
            regionId: state.regionId,
            status: "ACTIVE",
          },
          select: { id: true },
        })
      : [];
    const hqViewers = await this.prisma.user.findMany({
      where: {
        role: { in: [Role.SENIOR_PASTOR, Role.RESIDENT_PASTOR] },
        status: "ACTIVE",
      },
      select: { id: true },
    });
    void this.notifyRollupForwarded(
      state.regionId ? regionalPastors : hqViewers,
      state.name,
      weekOf,
      user.name,
    );

    return this.getStateSummary(user, weekOf);
  }

  async getDistrictSummary(user: AuthUser, weekOf: string) {
    const districtId = this.assertDistrictPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const district = await this.prisma.district.findUnique({
      where: { id: districtId },
      include: {
        branches: { orderBy: { name: "asc" } },
      },
    });
    if (!district) {
      throw new NotFoundException("District not found");
    }

    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        weekOf: weekOfDate,
        branchId: { in: district.branches.map((branch) => branch.id) },
      },
      include: weeklyReportInclude,
    });

    const branches = this.buildBranchRows(district.branches, reports, weekOf);
    const rollup = await this.getRollup(SummaryScopeType.DISTRICT, districtId, weekOfDate);

    return {
      weekOf,
      district: { id: district.id, name: district.name },
      rollup: toRollupView(rollup),
      totals: {
        attendance: this.sumAttendance(reports),
        finance: this.sumFinance(reports),
      },
      branches,
      summary: this.countSummary(branches),
    };
  }

  async getRegionSummary(user: AuthUser, weekOf: string) {
    const regionId = this.assertRegionalPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const region = await this.prisma.region.findUnique({
      where: { id: regionId },
      include: {
        states: {
          orderBy: { name: "asc" },
          include: { branches: { orderBy: { name: "asc" } } },
        },
      },
    });
    if (!region) {
      throw new NotFoundException("Region not found");
    }

    const stateIds = region.states.map((state) => state.id);
    const branchIds = region.states.flatMap((state) =>
      state.branches.map((branch) => branch.id),
    );
    const [reports, stateRollups, regionRollup] = await Promise.all([
      this.prisma.weeklyReport.findMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: branchIds },
        },
        include: weeklyReportInclude,
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.STATE,
          scopeId: { in: stateIds },
        },
      }),
      this.getRollup(SummaryScopeType.REGION, regionId, weekOfDate),
    ]);

    const stateRollupById = new Map(
      stateRollups.map((rollup) => [rollup.scopeId, rollup]),
    );

    const states = await Promise.all(
      region.states.map(async (state) => {
      const stateRollup = stateRollupById.get(state.id) ?? null;
      const stateManned = await this.scopeHasActivePastor(
        { stateId: state.id },
        Role.STATE_PASTOR,
      );
      const forwarded = isRollupVisibleToUpstream(stateRollup) || !stateManned;
      const stateReports = reports.filter(
        (report) => report.branch.stateId === state.id,
      );
      const branches = forwarded
        ? this.buildBranchRows(state.branches, stateReports, weekOf)
        : [];

      return {
        state: { id: state.id, name: state.name },
        rollup: toRollupView(stateRollup),
        forwarded,
        totals: forwarded
          ? {
              attendance: this.sumAttendance(stateReports),
              finance: this.sumFinance(stateReports),
            }
          : {
              attendance: {
                adultCount: 0,
                teenageCount: 0,
                childrenCount: 0,
                menCount: 0,
                womenCount: 0,
                youthCount: 0,
                midweekAttendance: 0,
                firstTimeVisitors: 0,
                newConverts: 0,
                followUpVisits: 0,
                unitsActive: 0,
                outreachHeld: 0,
              },
              finance: { tithe: 0, offering: 0, other: 0, currency: "NGN" },
            },
        branches,
        summary: forwarded
          ? this.countSummary(branches)
          : { total: state.branches.length, submitted: 0, missed: 0, pending: 0 },
      };
      }),
    );

    const visibleReports = reports.filter((report) => {
      const stateRollup = stateRollupById.get(report.branch.stateId);
      return isRollupVisibleToUpstream(stateRollup ?? null);
    });
    const allBranches = states.flatMap((state) => state.branches);

    return {
      weekOf,
      region: { id: region.id, name: region.name },
      rollup: toRollupView(regionRollup),
      totals: {
        attendance: this.sumAttendance(visibleReports),
        finance: this.sumFinance(visibleReports),
      },
      states,
      summary: this.countSummary(allBranches),
    };
  }

  async getZoneSummary(user: AuthUser, weekOf: string) {
    const zoneId = this.assertZonalPastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId },
      include: {
        branches: { orderBy: { name: "asc" } },
      },
    });
    if (!zone) {
      throw new NotFoundException("Zone not found");
    }

    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        weekOf: weekOfDate,
        branchId: { in: zone.branches.map((branch) => branch.id) },
      },
      include: weeklyReportInclude,
    });

    const districtIds = [
      ...new Set(
        zone.branches
          .map((branch) => branch.districtId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const [districtPastors, districtRollups] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          role: Role.DISTRICT_PASTOR,
          status: "ACTIVE",
          districtId: { in: districtIds },
        },
        select: { districtId: true },
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.DISTRICT,
          scopeId: { in: districtIds },
        },
      }),
    ]);
    const mannedDistricts = new Set(districtPastors.map((u) => u.districtId));
    const forwardedDistricts = new Set(
      districtRollups.filter(isRollupVisibleToUpstream).map((r) => r.scopeId),
    );
    const visibleReports = reports.filter((report) => {
      const districtId = report.branch.districtId;
      if (!districtId || !mannedDistricts.has(districtId)) return true;
      return forwardedDistricts.has(districtId);
    });

    const branches = this.buildBranchRows(zone.branches, visibleReports, weekOf);
    const rollup = await this.getRollup(SummaryScopeType.ZONE, zoneId, weekOfDate);

    return {
      weekOf,
      zone: { id: zone.id, name: zone.name },
      rollup: toRollupView(rollup),
      totals: {
        attendance: this.sumAttendance(visibleReports),
        finance: this.sumFinance(visibleReports),
      },
      branches,
      summary: this.countSummary(branches),
    };
  }

  async getStateSummary(user: AuthUser, weekOf: string) {
    const stateId = this.assertStatePastor(user);
    const weekOfDate = parseReportDate(weekOf);

    const state = await this.prisma.state.findUnique({
      where: { id: stateId },
      include: {
        zones: {
          orderBy: { name: "asc" },
          include: {
            branches: { orderBy: { name: "asc" } },
          },
        },
        branches: {
          where: { zoneId: null },
          orderBy: { name: "asc" },
        },
      },
    });
    if (!state) {
      throw new NotFoundException("State not found");
    }

    const zoneIds = state.zones.map((zone) => zone.id);
    const branchIds = [
      ...state.zones.flatMap((zone) => zone.branches.map((branch) => branch.id)),
      ...state.branches.map((branch) => branch.id),
    ];
    const [reports, zoneRollups, stateRollup] = await Promise.all([
      this.prisma.weeklyReport.findMany({
        where: {
          weekOf: weekOfDate,
          branchId: { in: branchIds },
        },
        include: weeklyReportInclude,
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.ZONE,
          scopeId: { in: zoneIds },
        },
      }),
      this.getRollup(SummaryScopeType.STATE, stateId, weekOfDate),
    ]);

    const zoneRollupById = new Map(zoneRollups.map((rollup) => [rollup.scopeId, rollup]));

    const zones = await Promise.all(
      state.zones.map(async (zone) => {
        const zoneRollup = zoneRollupById.get(zone.id) ?? null;
        const forwarded = isRollupVisibleToUpstream(zoneRollup);
        const zoneReports = reports.filter((report) => report.branch.zoneId === zone.id);
        const branches = forwarded
          ? this.buildBranchRows(zone.branches, zoneReports, weekOf)
          : [];

        return {
          zone: { id: zone.id, name: zone.name },
          rollup: toRollupView(zoneRollup),
          forwarded,
          totals: forwarded
            ? {
                attendance: this.sumAttendance(zoneReports),
                finance: this.sumFinance(zoneReports),
              }
            : {
                attendance: {
              adultCount: 0,
              teenageCount: 0,
              childrenCount: 0,
              menCount: 0,
              womenCount: 0,
              youthCount: 0,
              midweekAttendance: 0,
              firstTimeVisitors: 0,
              newConverts: 0,
              followUpVisits: 0,
              unitsActive: 0,
              outreachHeld: 0,
            },
                finance: { tithe: 0, offering: 0, other: 0, currency: "NGN" },
              },
          branches,
          summary: forwarded
            ? this.countSummary(branches)
            : { total: zone.branches.length, submitted: 0, missed: 0, pending: 0 },
        };
      }),
    );

    const unzonedRows = this.buildBranchRows(state.branches, reports, weekOf);
    if (unzonedRows.length > 0) {
      zones.push({
        zone: { id: `unzoned:${state.id}`, name: "No zone" },
        rollup: toRollupView(null),
        forwarded: true,
        totals: {
          attendance: this.sumAttendance(
            reports.filter((report) => !report.branch.zoneId),
          ),
          finance: this.sumFinance(reports.filter((report) => !report.branch.zoneId)),
        },
        branches: unzonedRows,
        summary: this.countSummary(unzonedRows),
      });
    }

    const visibleReports = reports.filter((report) => {
      if (!report.branch.zoneId) return report.branch.stateId === state.id;
      const zoneRollup = zoneRollupById.get(report.branch.zoneId);
      return isRollupVisibleToUpstream(zoneRollup ?? null);
    });
    const allBranches = zones.flatMap((zone) => zone.branches);

    return {
      weekOf,
      state: { id: state.id, name: state.name },
      rollup: toRollupView(stateRollup),
      totals: {
        attendance: this.sumAttendance(visibleReports),
        finance: this.sumFinance(visibleReports),
      },
      zones,
      summary: this.countSummary(allBranches),
    };
  }

  async getNationalSummary(user: AuthUser, weekOf: string) {
    this.assertHqViewer(user);
    const weekOfDate = parseReportDate(weekOf);

    const states = await this.prisma.state.findMany({
      orderBy: { name: "asc" },
      include: {
        zones: {
          orderBy: { name: "asc" },
          include: {
            branches: { orderBy: { name: "asc" } },
          },
        },
        branches: {
          where: { zoneId: null },
          orderBy: { name: "asc" },
        },
      },
    });

    const stateIds = states.map((state) => state.id);
    const zoneIds = states.flatMap((state) => state.zones.map((zone) => zone.id));

    const [reports, stateRollups, zoneRollups] = await Promise.all([
      this.prisma.weeklyReport.findMany({
        where: { weekOf: weekOfDate },
        include: weeklyReportInclude,
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.STATE,
          scopeId: { in: stateIds },
        },
      }),
      this.prisma.hierarchyWeeklyRollup.findMany({
        where: {
          weekOf: weekOfDate,
          scopeType: PrismaSummaryScopeType.ZONE,
          scopeId: { in: zoneIds },
        },
      }),
    ]);

    const stateRollupById = new Map(stateRollups.map((rollup) => [rollup.scopeId, rollup]));
    const zoneRollupById = new Map(zoneRollups.map((rollup) => [rollup.scopeId, rollup]));

    const stateSummaries = states.map((state) => {
      const stateReports = reports.filter(
        (report) => report.branch.stateId === state.id,
      );
      const stateRollup = stateRollupById.get(state.id) ?? null;

      const zones = state.zones.map((zone) => {
        const zoneRollup = zoneRollupById.get(zone.id) ?? null;
        const zoneReports = stateReports.filter((report) => report.branch.zoneId === zone.id);
        const branches = this.buildBranchRows(zone.branches, zoneReports, weekOf);

        return {
          zone: { id: zone.id, name: zone.name },
          rollup: toRollupView(zoneRollup),
          forwarded: isRollupVisibleToUpstream(zoneRollup),
          totals: {
            attendance: this.sumAttendance(zoneReports),
            finance: this.sumFinance(zoneReports),
          },
          branches,
          summary: this.countSummary(branches),
        };
      });

      const unzoned = state.branches.filter((branch) => !branch.zoneId);
      if (unzoned.length > 0) {
        const unzonedReports = stateReports.filter((report) => !report.branch.zoneId);
        const unzonedRows = this.buildBranchRows(unzoned, unzonedReports, weekOf);
        zones.push({
          zone: { id: `unzoned:${state.id}`, name: "No zone" },
          rollup: toRollupView(null),
          forwarded: true,
          totals: {
            attendance: this.sumAttendance(unzonedReports),
            finance: this.sumFinance(unzonedReports),
          },
          branches: unzonedRows,
          summary: this.countSummary(unzonedRows),
        });
      }

      const treeBranches = zones.flatMap((zone) => zone.branches);
      const visibleReports = isRollupVisibleToUpstream(stateRollup)
        ? stateReports.filter((report) => {
            if (!report.branch.zoneId) return true;
            return isRollupVisibleToUpstream(zoneRollupById.get(report.branch.zoneId) ?? null);
          })
        : [];

      return {
        state: { id: state.id, name: state.name },
        rollup: toRollupView(stateRollup),
        totals: {
          attendance: this.sumAttendance(visibleReports),
          finance: this.sumFinance(visibleReports),
        },
        zones,
        summary: this.countSummary(treeBranches),
      };
    });

    const forwardedBranches = stateSummaries.flatMap((state) => {
      if (state.rollup.status !== "FORWARDED") return [];
      return state.zones
        .filter((zone) => zone.forwarded)
        .flatMap((zone) => zone.branches);
    });
    const coverageRows = states.flatMap((state) => {
      const branches = [
        ...state.zones.flatMap((zone) => zone.branches),
        ...state.branches,
      ];
      const stateReports = reports.filter((report) => report.branch.stateId === state.id);
      return this.buildBranchRows(branches, stateReports, weekOf);
    });
    const visibleReports = reports.filter((report) => {
      const stateRollup = stateRollupById.get(report.branch.stateId);
      if (!isRollupVisibleToUpstream(stateRollup ?? null)) return false;
      if (!report.branch.zoneId) return true;
      const zoneRollup = zoneRollupById.get(report.branch.zoneId);
      return isRollupVisibleToUpstream(zoneRollup ?? null);
    });

    return {
      weekOf,
      totals: {
        attendance: this.sumAttendance(visibleReports),
        finance: this.sumFinance(visibleReports),
      },
      states: stateSummaries,
      summary: this.countSummary(forwardedBranches),
      coverage: this.countSummary(coverageRows),
    };
  }

  async getNationalAnalytics(user: AuthUser, weekOf: string, weeks = 12) {
    this.assertHqViewer(user);
    const weekRange = listWeekRange(weekOf, weeks);
    const weekDates = weekRange.map((w) => parseReportDate(w));
    const anchorWeekDate = parseReportDate(weekOf);

    const states = await this.prisma.state.findMany({
      orderBy: { name: "asc" },
      include: {
        zones: {
          include: {
            branches: true,
          },
        },
      },
    });

    const branchCountByState = new Map<string, number>();
    const stateMeta = new Map(states.map((state) => [state.id, { id: state.id, name: state.name }]));
    for (const state of states) {
      const branchCount = state.zones.reduce(
        (count, zone) => count + zone.branches.length,
        0,
      );
      branchCountByState.set(state.id, branchCount);
    }

    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        weekOf: { in: weekDates },
      },
      include: {
        attendance: true,
        finance: true,
        branch: {
          include: {
            state: true,
            zone: {
              include: {
                state: true,
              },
            },
          },
        },
      },
    });

    type StateAttendance = {
      stateId: string;
      stateName: string;
      adultCount: number;
      teenageCount: number;
      childrenCount: number;
      menCount: number;
      womenCount: number;
      youthCount: number;
      total: number;
    };

    const attendanceByWeekAndState = new Map<string, Map<string, StateAttendance>>();

    for (const weekKey of weekRange) {
      attendanceByWeekAndState.set(weekKey, new Map());
    }

    const financeByState = new Map<
      string,
      {
        stateId: string;
        stateName: string;
        tithe: number;
        offering: number;
        other: number;
        total: number;
        currency: string;
        branchesSubmitted: number;
        branchesTotal: number;
      }
    >();

    for (const state of states) {
      financeByState.set(state.id, {
        stateId: state.id,
        stateName: state.name,
        tithe: 0,
        offering: 0,
        other: 0,
        total: 0,
        currency: "NGN",
        branchesSubmitted: 0,
        branchesTotal: branchCountByState.get(state.id) ?? 0,
      });
    }

    const financeBranchesByState = new Map<string, Set<string>>();

    for (const report of reports) {
      const stateId = report.branch.stateId ?? report.branch.zone?.stateId;
      if (!stateId) continue;
      const stateInfo = stateMeta.get(stateId);
      if (!stateInfo) continue;

      const reportWeekKey = formatReportDate(report.weekOf);
      const weekMap = attendanceByWeekAndState.get(reportWeekKey);
      if (weekMap && report.attendance) {
        const existing = weekMap.get(stateId) ?? {
          stateId,
          stateName: stateInfo.name,
          adultCount: 0,
          teenageCount: 0,
          childrenCount: 0,
          menCount: 0,
          womenCount: 0,
          youthCount: 0,
          total: 0,
        };
        existing.adultCount += report.attendance.adultCount;
        existing.teenageCount += report.attendance.teenageCount;
        existing.childrenCount += report.attendance.childrenCount;
        existing.menCount += report.attendance.menCount;
        existing.womenCount += report.attendance.womenCount;
        existing.youthCount += report.attendance.youthCount;
        existing.total =
          existing.adultCount +
          existing.teenageCount +
          existing.childrenCount +
          existing.menCount +
          existing.womenCount +
          existing.youthCount;
        weekMap.set(stateId, existing);
      }

      if (report.weekOf.getTime() === anchorWeekDate.getTime() && report.finance) {
        const financeRow = financeByState.get(stateId);
        if (!financeRow) continue;

        financeRow.tithe += Number(report.finance.tithe);
        financeRow.offering += Number(report.finance.offering);
        financeRow.other += Number(report.finance.other);
        financeRow.total = financeRow.tithe + financeRow.offering + financeRow.other;
        financeRow.currency = report.finance.currency;

        const branchSet = financeBranchesByState.get(stateId) ?? new Set<string>();
        branchSet.add(report.branchId);
        financeBranchesByState.set(stateId, branchSet);
      }
    }

    for (const [stateId, branchSet] of financeBranchesByState) {
      const financeRow = financeByState.get(stateId);
      if (financeRow) {
        financeRow.branchesSubmitted = branchSet.size;
      }
    }

    const attendanceTrend = weekRange.map((weekKey) => {
      const weekMap = attendanceByWeekAndState.get(weekKey) ?? new Map();
      const byState = states
        .map((state) => {
          const row = weekMap.get(state.id);
          return (
            row ?? {
              stateId: state.id,
              stateName: state.name,
              adultCount: 0,
              teenageCount: 0,
              childrenCount: 0,
              menCount: 0,
              womenCount: 0,
              youthCount: 0,
              total: 0,
            }
          );
        })
        .filter((row) => row.total > 0);

      return {
        weekOf: weekKey,
        weekLabel: formatWeekChartLabel(weekKey),
        byState,
      };
    });

    return {
      weekOf,
      weeks: weekRange.length,
      attendanceTrend,
      financeByState: states.map((state) => financeByState.get(state.id)!),
    };
  }

  private growthMetric(current: number, previous: number) {
    const change = current - previous;
    return {
      current,
      previous,
      change,
      changePercent: previous > 0 ? Math.round((change / previous) * 100) : null,
    };
  }

  private reportAttendance(report: {
    attendance: {
      adultCount: number;
      teenageCount: number;
      childrenCount: number;
    } | null;
  }) {
    if (!report.attendance) return 0;
    return (
      report.attendance.adultCount +
      report.attendance.teenageCount +
      report.attendance.childrenCount
    );
  }

  private reportFinance(report: {
    finance: { tithe: unknown; offering: unknown; other: unknown; currency: string } | null;
  }) {
    if (!report.finance) return { total: 0, currency: "NGN" };
    return {
      total:
        Number(report.finance.tithe) +
        Number(report.finance.offering) +
        Number(report.finance.other),
      currency: report.finance.currency || "NGN",
    };
  }

  private async loadGrowthReports(weekOf: string, previousWeekOf: string) {
    return this.prisma.weeklyReport.findMany({
      where: {
        weekOf: {
          in: [parseReportDate(weekOf), parseReportDate(previousWeekOf)],
        },
      },
      include: {
        attendance: true,
        finance: true,
        branch: { select: { id: true, name: true, stateId: true, zoneId: true } },
      },
    });
  }

  async getNationalGrowth(user: AuthUser, weekOf: string) {
    this.assertHqViewer(user);
    const previousWeekOf = shiftWeekOf(weekOf, -1);
    const currentKey = weekOf;
    const previousKey = previousWeekOf;

    const [states, reports] = await Promise.all([
      this.prisma.state.findMany({
        orderBy: { name: "asc" },
        include: {
          statePastor: { select: { name: true } },
          branches: { select: { id: true } },
        },
      }),
      this.loadGrowthReports(weekOf, previousWeekOf),
    ]);

    const byState = new Map<
      string,
      { attendanceCurrent: number; attendancePrevious: number; financeCurrent: number; financePrevious: number; reporting: Set<string> }
    >();
    for (const state of states) {
      byState.set(state.id, {
        attendanceCurrent: 0,
        attendancePrevious: 0,
        financeCurrent: 0,
        financePrevious: 0,
        reporting: new Set(),
      });
    }

    let attendanceCurrent = 0;
    let attendancePrevious = 0;
    let financeCurrent = 0;
    let financePrevious = 0;
    let currency = "NGN";

    for (const report of reports) {
      const bucket = byState.get(report.branch.stateId);
      if (!bucket) continue;
      const weekKey = formatReportDate(report.weekOf);
      const people = this.reportAttendance(report);
      const money = this.reportFinance(report);
      currency = money.currency || currency;
      const isCurrent = weekKey === currentKey;
      if (isCurrent) {
        bucket.attendanceCurrent += people;
        bucket.financeCurrent += money.total;
        bucket.reporting.add(report.branchId);
        attendanceCurrent += people;
        financeCurrent += money.total;
      } else if (weekKey === previousKey) {
        bucket.attendancePrevious += people;
        bucket.financePrevious += money.total;
        attendancePrevious += people;
        financePrevious += money.total;
      }
    }

    const stateRows = states
      .map((state) => {
        const bucket = byState.get(state.id)!;
        return {
          stateId: state.id,
          stateName: state.name,
          statePastorName: state.statePastor?.name ?? null,
          attendance: this.growthMetric(bucket.attendanceCurrent, bucket.attendancePrevious),
          finance: this.growthMetric(bucket.financeCurrent, bucket.financePrevious),
          branchesReporting: bucket.reporting.size,
          branchesTotal: state.branches.length,
        };
      })
      .sort((a, b) => a.attendance.change - b.attendance.change || a.finance.change - b.finance.change);

    return {
      weekOf,
      previousWeekOf,
      weekLabel: formatWeekEndingLabel(weekOf),
      previousWeekLabel: formatWeekEndingLabel(previousWeekOf),
      attendance: this.growthMetric(attendanceCurrent, attendancePrevious),
      finance: this.growthMetric(financeCurrent, financePrevious),
      currency,
      states: stateRows,
    };
  }

  async getStateGrowth(user: AuthUser, stateId: string, weekOf: string) {
    this.assertHqViewer(user);
    const previousWeekOf = shiftWeekOf(weekOf, -1);
    const state = await this.prisma.state.findUnique({
      where: { id: stateId },
      include: {
        statePastor: { select: { name: true } },
        branches: {
          orderBy: { name: "asc" },
          include: { zone: { select: { name: true } } },
        },
      },
    });
    if (!state) {
      throw new NotFoundException("State not found");
    }

    const reports = await this.loadGrowthReports(weekOf, previousWeekOf);
    const branchIds = new Set(state.branches.map((branch) => branch.id));
    const byBranch = new Map<
      string,
      { attendanceCurrent: number; attendancePrevious: number; financeCurrent: number; financePrevious: number }
    >();
    for (const branch of state.branches) {
      byBranch.set(branch.id, {
        attendanceCurrent: 0,
        attendancePrevious: 0,
        financeCurrent: 0,
        financePrevious: 0,
      });
    }

    let currency = "NGN";
    for (const report of reports) {
      if (!branchIds.has(report.branchId)) continue;
      const bucket = byBranch.get(report.branchId);
      if (!bucket) continue;
      const weekKey = formatReportDate(report.weekOf);
      const people = this.reportAttendance(report);
      const money = this.reportFinance(report);
      currency = money.currency || currency;
      if (weekKey === weekOf) {
        bucket.attendanceCurrent += people;
        bucket.financeCurrent += money.total;
      } else if (weekKey === previousWeekOf) {
        bucket.attendancePrevious += people;
        bucket.financePrevious += money.total;
      }
    }

    const branches = state.branches
      .map((branch) => {
        const bucket = byBranch.get(branch.id)!;
        return {
          branchId: branch.id,
          branchName: branch.name,
          zoneName: branch.zone?.name ?? null,
          attendance: this.growthMetric(bucket.attendanceCurrent, bucket.attendancePrevious),
          finance: this.growthMetric(bucket.financeCurrent, bucket.financePrevious),
        };
      })
      .sort(
        (a, b) =>
          Math.abs(b.attendance.change) - Math.abs(a.attendance.change) ||
          Math.abs(b.finance.change) - Math.abs(a.finance.change) ||
          a.branchName.localeCompare(b.branchName),
      );

    const attendance = this.growthMetric(
      branches.reduce((sum, branch) => sum + branch.attendance.current, 0),
      branches.reduce((sum, branch) => sum + branch.attendance.previous, 0),
    );
    const finance = this.growthMetric(
      branches.reduce((sum, branch) => sum + branch.finance.current, 0),
      branches.reduce((sum, branch) => sum + branch.finance.previous, 0),
    );

    return {
      weekOf,
      previousWeekOf,
      weekLabel: formatWeekEndingLabel(weekOf),
      previousWeekLabel: formatWeekEndingLabel(previousWeekOf),
      state: {
        id: state.id,
        name: state.name,
        pastorName: state.statePastor?.name ?? null,
      },
      attendance,
      finance,
      currency,
      branches,
    };
  }

  async listFeedback(user: AuthUser, reportId: string) {
    await this.getReportForAccess(user, reportId);

    const items = await this.prisma.feedback.findMany({
      where: { reportId },
      include: {
        fromUser: { select: { id: true, name: true } },
        toUser: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return { items: items.map(toFeedbackView) };
  }

  async createFeedback(user: AuthUser, reportId: string, dto: CreateFeedbackDto) {
    const report = await this.getReportForAccess(user, reportId);
    let toUserId: string;

    if (dto.replyToId) {
      const parent = await this.prisma.feedback.findFirst({
        where: { id: dto.replyToId, reportId },
      });
      if (!parent) {
        throw new NotFoundException("Feedback not found");
      }
      if (parent.toUserId !== user.id && parent.fromUserId !== user.id) {
        throw new ForbiddenException("You cannot reply to this feedback");
      }
      toUserId =
        parent.fromUserId === user.id ? parent.toUserId : parent.fromUserId;
    } else {
      this.assertCanLeaveFeedback(user);
      toUserId = report.submittedById;
    }

    const recipient = await this.prisma.user.findUnique({
      where: { id: toUserId },
      select: { id: true, name: true, email: true },
    });
    if (!recipient) {
      throw new NotFoundException("Recipient not found");
    }

    const feedback = await this.prisma.feedback.create({
      data: {
        reportId,
        fromUserId: user.id,
        toUserId,
        message: dto.message.trim(),
      },
      include: {
        fromUser: { select: { id: true, name: true } },
        toUser: { select: { id: true, name: true } },
      },
    });

    const isReply = Boolean(dto.replyToId);
    const notificationTitle = isReply
      ? `Reply on ${report.branch.name}`
      : `Feedback on ${report.branch.name}`;
    const notificationBody = isReply
      ? `${user.name} replied on the weekly report thread.`
      : `${user.name} left feedback on your weekly report.`;
    await this.prisma.notification.create({
      data: {
        userId: toUserId,
        type: NotificationType.FEEDBACK_RECEIVED,
        title: notificationTitle,
        body: notificationBody,
        metadata: {
          reportId: report.id,
          feedbackId: feedback.id,
          branchId: report.branchId,
        },
      },
    });
    await this.pushService.sendToUsers([toUserId], notificationTitle, notificationBody, {
      reportId: report.id,
      feedbackId: feedback.id,
      branchId: report.branchId,
    });

    const weekLabel = formatReportDate(report.weekOf);
    const reportUrl = `${getWebAppUrl()}/reports/submit`;

    void this.emailService
      .sendFeedbackNotification(
        recipient.email,
        recipient.name,
        user.name,
        report.branch.name,
        weekLabel,
        feedback.message,
        reportUrl,
      )
      .catch(() => {
        // Email failures should not roll back feedback creation.
      });

    return toFeedbackView(feedback);
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  NotificationType,
  Prisma,
  ReportingClosureReason,
  ReportingCycleType,
  ReportingFollowupStatus,
  Role as DbRole,
  SummaryScopeType,
} from "@repo/database";
import {
  Role,
  computeWeekOf,
  getSubmissionDeadlineUtc,
  getTodayInLagos,
  parseReportDate,
  shiftWeekOf,
} from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import {
  districtSeatId,
  regionalSeatId,
  seatRoles,
  stateSeatId,
  zonalSeatId,
} from "../common/scope-seats";
import { PrismaService } from "../prisma/prisma.service";
import type { ListReportingFollowupsDto } from "./dto/reporting-followups.dto";

const HQ_SCOPE_ID = "hq";
const TERMINAL = new Set<ReportingFollowupStatus>([ReportingFollowupStatus.CLOSED]);

type ScopeRef = { scopeType: SummaryScopeType; scopeId: string };

type FollowupWithRelations = Prisma.ReportingFollowupGetPayload<{
  include: {
    acknowledgedBy: { select: { id: true; name: true } };
    escalatedBy: { select: { id: true; name: true } };
    closedBy: { select: { id: true; name: true } };
  };
}>;

const followupInclude = {
  acknowledgedBy: { select: { id: true, name: true } },
  escalatedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
} satisfies Prisma.ReportingFollowupInclude;

export function weeklyFollowupDates(weekOf: string) {
  const sunday = parseReportDate(weekOf);
  const dueAt = new Date(sunday.getTime() + 24 * 60 * 60 * 1000);
  dueAt.setUTCHours(11, 0, 0, 0); // Monday 12:00 Africa/Lagos.
  return { dueAt, lateAfter: getSubmissionDeadlineUtc(weekOf) };
}

function monthlyPeriodKey(month: number, year: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function monthlyFollowupDates(month: number, year: number) {
  const dueMonth = month === 12 ? 1 : month + 1;
  const dueYear = month === 12 ? year + 1 : year;
  return {
    dueAt: new Date(Date.UTC(dueYear, dueMonth - 1, 7, 8, 0, 0)), // 9am Lagos on the 7th after month-end.
    lateAfter: new Date(Date.UTC(dueYear, dueMonth - 1, 7, 22, 59, 59)), // end of 7th Lagos.
  };
}

@Injectable()
export class ReportingFollowupsService {
  constructor(private readonly prisma: PrismaService) {}

  private isHq(user: AuthUser): boolean {
    return user.role === Role.SENIOR_PASTOR || user.role === Role.RESIDENT_PASTOR;
  }

  private ownsScope(user: AuthUser, scopeType: SummaryScopeType, scopeId: string): boolean {
    if (this.isHq(user)) return true;
    if (scopeType === SummaryScopeType.HQ) return false;
    if (scopeType === SummaryScopeType.DISTRICT) return districtSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.ZONE) return zonalSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.STATE) return stateSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.REGION) return regionalSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.BRANCH) return user.branchId === scopeId;
    return false;
  }

  private async scopeManned(scopeType: SummaryScopeType, scopeId: string): Promise<boolean> {
    const config: Partial<Record<SummaryScopeType, [DbRole, Prisma.UserWhereInput]>> = {
      [SummaryScopeType.DISTRICT]: [DbRole.DISTRICT_PASTOR, { districtId: scopeId }],
      [SummaryScopeType.ZONE]: [DbRole.ZONAL_PASTOR, { zoneId: scopeId }],
      [SummaryScopeType.STATE]: [DbRole.STATE_PASTOR, { stateId: scopeId }],
      [SummaryScopeType.REGION]: [DbRole.REGIONAL_PASTOR, { regionId: scopeId }],
    };
    const entry = config[scopeType];
    if (!entry) return true;
    const [role, where] = entry;
    const count = await this.prisma.user.count({
      where: { role: { in: seatRoles(role) }, status: "ACTIVE", ...where },
    });
    return count > 0;
  }

  private async firstManned(
    candidates: Array<[SummaryScopeType, string | null]>,
  ): Promise<ScopeRef> {
    for (const [scopeType, scopeId] of candidates) {
      if (scopeId && (await this.scopeManned(scopeType, scopeId))) {
        return { scopeType, scopeId };
      }
    }
    return { scopeType: SummaryScopeType.HQ, scopeId: HQ_SCOPE_ID };
  }

  private async notifyOwner(owner: ScopeRef, title: string, body: string) {
    let users: Array<{ id: string }> = [];
    if (owner.scopeType === SummaryScopeType.HQ) {
      users = await this.prisma.user.findMany({
        where: {
          role: { in: [DbRole.SENIOR_PASTOR, DbRole.RESIDENT_PASTOR] },
          status: "ACTIVE",
        },
        select: { id: true },
      });
    } else {
      const config: Partial<Record<SummaryScopeType, [DbRole, Prisma.UserWhereInput]>> = {
        [SummaryScopeType.DISTRICT]: [DbRole.DISTRICT_PASTOR, { districtId: owner.scopeId }],
        [SummaryScopeType.ZONE]: [DbRole.ZONAL_PASTOR, { zoneId: owner.scopeId }],
        [SummaryScopeType.STATE]: [DbRole.STATE_PASTOR, { stateId: owner.scopeId }],
        [SummaryScopeType.REGION]: [DbRole.REGIONAL_PASTOR, { regionId: owner.scopeId }],
      };
      const entry = config[owner.scopeType];
      if (entry) {
        const [role, where] = entry;
        users = await this.prisma.user.findMany({
          where: { role: { in: seatRoles(role) }, status: "ACTIVE", ...where },
          select: { id: true },
        });
      }
    }
    if (!users.length) return;
    await this.prisma.notification.createMany({
      data: users.map((target) => ({
        userId: target.id,
        type: NotificationType.REPORT_MISSED,
        title,
        body,
      })),
    });
  }

  private async upsertFollowup(input: {
    cycleType: ReportingCycleType;
    subjectScopeType: SummaryScopeType;
    subjectScopeId: string;
    subjectLabel: string;
    periodKey: string;
    dueAt: Date;
    lateAfter: Date;
    filed: boolean;
    initialOwner: ScopeRef;
    notifyOnCreate: boolean;
    now: Date;
  }) {
    const unique = {
      cycleType_subjectScopeType_subjectScopeId_periodKey: {
        cycleType: input.cycleType,
        subjectScopeType: input.subjectScopeType,
        subjectScopeId: input.subjectScopeId,
        periodKey: input.periodKey,
      },
    };
    const existing = await this.prisma.reportingFollowup.findUnique({ where: unique });

    if (input.filed) {
      if (existing && existing.status !== ReportingFollowupStatus.CLOSED) {
        await this.prisma.reportingFollowup.update({
          where: { id: existing.id },
          data: {
            status: ReportingFollowupStatus.CLOSED,
            closureReason: ReportingClosureReason.FILED,
            closedAt: input.now,
          },
        });
      }
      return;
    }

    if (input.now < input.dueAt) return;

    const currentStatus = input.now > input.lateAfter
      ? ReportingFollowupStatus.LATE
      : ReportingFollowupStatus.DUE;

    if (!existing) {
      const created = await this.prisma.reportingFollowup.create({
        data: {
          cycleType: input.cycleType,
          subjectScopeType: input.subjectScopeType,
          subjectScopeId: input.subjectScopeId,
          subjectLabel: input.subjectLabel,
          periodKey: input.periodKey,
          dueAt: input.dueAt,
          lateAfter: input.lateAfter,
          status: currentStatus,
          ownerScopeType: input.initialOwner.scopeType,
          ownerScopeId: input.initialOwner.scopeId,
        },
      });
      if (input.notifyOnCreate) {
        await this.notifyOwner(
          input.initialOwner,
          input.cycleType === ReportingCycleType.WEEKLY_B1
            ? "Weekly report needs follow-up"
            : "B4 filing needs follow-up",
          `${input.subjectLabel} is ${currentStatus === ReportingFollowupStatus.LATE ? "late" : "due"} for ${input.periodKey}.`,
        );
      }
      return created;
    }

    if (
      existing.status === ReportingFollowupStatus.DUE &&
      currentStatus === ReportingFollowupStatus.LATE
    ) {
      await this.prisma.reportingFollowup.update({
        where: { id: existing.id },
        data: { status: ReportingFollowupStatus.LATE },
      });
    }
    if (existing.subjectLabel !== input.subjectLabel) {
      await this.prisma.reportingFollowup.update({
        where: { id: existing.id },
        data: { subjectLabel: input.subjectLabel },
      });
    }
  }

  /** Synchronise current/recent accountability rows and close anything now filed. */
  async syncCurrent(now = new Date()): Promise<void> {
    const currentWeek = computeWeekOf(getTodayInLagos());
    const weeks = [0, -1, -2, -3].map((offset) => shiftWeekOf(currentWeek, offset));
    const [branches, weeklyReports] = await Promise.all([
      this.prisma.branch.findMany({
        include: { state: { select: { id: true, regionId: true } } },
        orderBy: { name: "asc" },
      }),
      this.prisma.weeklyReport.findMany({
        where: { weekOf: { in: weeks.map((week) => parseReportDate(week)) } },
        select: { branchId: true, weekOf: true },
      }),
    ]);
    const filedWeekly = new Set(
      weeklyReports.map((report) => `${report.branchId}:${report.weekOf.toISOString().slice(0, 10)}`),
    );
    for (const week of weeks) {
      const dates = weeklyFollowupDates(week);
      for (const branch of branches) {
        const owner = await this.firstManned([
          [SummaryScopeType.DISTRICT, branch.districtId],
          [SummaryScopeType.ZONE, branch.zoneId],
          [SummaryScopeType.STATE, branch.stateId],
          [SummaryScopeType.REGION, branch.state?.regionId ?? null],
        ]);
        await this.upsertFollowup({
          cycleType: ReportingCycleType.WEEKLY_B1,
          subjectScopeType: SummaryScopeType.BRANCH,
          subjectScopeId: branch.id,
          subjectLabel: branch.name,
          periodKey: week,
          ...dates,
          filed: filedWeekly.has(`${branch.id}:${week}`),
          initialOwner: owner,
          notifyOnCreate: week === currentWeek,
          now,
        });
      }
    }

    const nowMonth = now.getMonth() + 1;
    const nowYear = now.getFullYear();
    const periods = [
      { month: nowMonth, year: nowYear, current: true },
      nowMonth === 1
        ? { month: 12, year: nowYear - 1, current: false }
        : { month: nowMonth - 1, year: nowYear, current: false },
    ];
    const [zones, states, regions, summaries] = await Promise.all([
      this.prisma.zone.findMany({ include: { state: { select: { id: true, regionId: true } } } }),
      this.prisma.state.findMany({ select: { id: true, name: true, regionId: true } }),
      this.prisma.region.findMany({ select: { id: true, name: true } }),
      this.prisma.monthlySummary.findMany({
        where: {
          OR: periods.map((period) => ({ month: period.month, year: period.year })),
          filedAt: { not: null },
        },
        select: { scopeType: true, scopeId: true, month: true, year: true },
      }),
    ]);
    const filedMonthly = new Set(
      summaries.map((summary) =>
        `${summary.scopeType}:${summary.scopeId}:${monthlyPeriodKey(summary.month, summary.year)}`,
      ),
    );
    for (const period of periods) {
      const periodKey = monthlyPeriodKey(period.month, period.year);
      const dates = monthlyFollowupDates(period.month, period.year);
      for (const zone of zones) {
        const owner = await this.firstManned([
          [SummaryScopeType.STATE, zone.stateId],
          [SummaryScopeType.REGION, zone.state?.regionId ?? null],
        ]);
        await this.upsertFollowup({
          cycleType: ReportingCycleType.MONTHLY_B4,
          subjectScopeType: SummaryScopeType.ZONE,
          subjectScopeId: zone.id,
          subjectLabel: zone.name,
          periodKey,
          ...dates,
          filed: filedMonthly.has(`ZONE:${zone.id}:${periodKey}`),
          initialOwner: owner,
          notifyOnCreate: period.current,
          now,
        });
      }
      for (const state of states) {
        const owner = await this.firstManned([[SummaryScopeType.REGION, state.regionId]]);
        await this.upsertFollowup({
          cycleType: ReportingCycleType.MONTHLY_B4,
          subjectScopeType: SummaryScopeType.STATE,
          subjectScopeId: state.id,
          subjectLabel: state.name,
          periodKey,
          ...dates,
          filed: filedMonthly.has(`STATE:${state.id}:${periodKey}`),
          initialOwner: owner,
          notifyOnCreate: period.current,
          now,
        });
      }
      for (const region of regions) {
        await this.upsertFollowup({
          cycleType: ReportingCycleType.MONTHLY_B4,
          subjectScopeType: SummaryScopeType.REGION,
          subjectScopeId: region.id,
          subjectLabel: region.name,
          periodKey,
          ...dates,
          filed: filedMonthly.has(`REGION:${region.id}:${periodKey}`),
          initialOwner: { scopeType: SummaryScopeType.HQ, scopeId: HQ_SCOPE_ID },
          notifyOnCreate: period.current,
          now,
        });
      }
    }
  }

  private async resolveScopeName(scopeType: SummaryScopeType, scopeId: string): Promise<string> {
    if (scopeType === SummaryScopeType.HQ) return "National";
    if (scopeType === SummaryScopeType.REGION) {
      return (await this.prisma.region.findUnique({ where: { id: scopeId }, select: { name: true } }))?.name ?? "Region";
    }
    if (scopeType === SummaryScopeType.STATE) {
      return (await this.prisma.state.findUnique({ where: { id: scopeId }, select: { name: true } }))?.name ?? "State";
    }
    if (scopeType === SummaryScopeType.ZONE) {
      return (await this.prisma.zone.findUnique({ where: { id: scopeId }, select: { name: true } }))?.name ?? "Zone";
    }
    if (scopeType === SummaryScopeType.DISTRICT) {
      return (await this.prisma.district.findUnique({ where: { id: scopeId }, select: { name: true } }))?.name ?? "District";
    }
    return (await this.prisma.branch.findUnique({ where: { id: scopeId }, select: { name: true } }))?.name ?? "Branch";
  }

  private async mapFollowup(row: FollowupWithRelations, user: AuthUser) {
    return {
      id: row.id,
      cycleType: row.cycleType,
      status: row.status,
      subjectScopeType: row.subjectScopeType,
      subjectScopeId: row.subjectScopeId,
      subjectLabel: row.subjectLabel,
      periodKey: row.periodKey,
      dueAt: row.dueAt.toISOString(),
      lateAfter: row.lateAfter.toISOString(),
      ownerScopeType: row.ownerScopeType,
      ownerScopeId: row.ownerScopeId,
      ownerLabel: await this.resolveScopeName(row.ownerScopeType, row.ownerScopeId),
      actionable: this.ownsScope(user, row.ownerScopeType, row.ownerScopeId),
      acknowledgedByName: row.acknowledgedBy?.name ?? null,
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      escalatedByName: row.escalatedBy?.name ?? null,
      escalatedAt: row.escalatedAt?.toISOString() ?? null,
      escalationNote: row.escalationNote,
      closureReason: row.closureReason,
      closureNote: row.closureNote,
      closedByName: row.closedBy?.name ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private subjectOwnedByUser(user: AuthUser, row: { subjectScopeType: SummaryScopeType; subjectScopeId: string }): boolean {
    if (row.subjectScopeType === SummaryScopeType.BRANCH) return user.branchId === row.subjectScopeId;
    if (row.subjectScopeType === SummaryScopeType.ZONE) return zonalSeatId(user) === row.subjectScopeId;
    if (row.subjectScopeType === SummaryScopeType.STATE) return stateSeatId(user) === row.subjectScopeId;
    if (row.subjectScopeType === SummaryScopeType.REGION) return regionalSeatId(user) === row.subjectScopeId;
    return false;
  }

  async list(user: AuthUser, query: ListReportingFollowupsDto) {
    await this.syncCurrent();
    const ownerFilters: Prisma.ReportingFollowupWhereInput[] = [];
    const seats: Array<[SummaryScopeType, string | null]> = [
      [SummaryScopeType.DISTRICT, districtSeatId(user)],
      [SummaryScopeType.ZONE, zonalSeatId(user)],
      [SummaryScopeType.STATE, stateSeatId(user)],
      [SummaryScopeType.REGION, regionalSeatId(user)],
    ];
    for (const [scopeType, scopeId] of seats) {
      if (scopeId) ownerFilters.push({ ownerScopeType: scopeType, ownerScopeId: scopeId });
    }
    const subjectFilters: Prisma.ReportingFollowupWhereInput[] = [];
    if (user.branchId) subjectFilters.push({ subjectScopeType: SummaryScopeType.BRANCH, subjectScopeId: user.branchId });
    const zoneId = zonalSeatId(user);
    if (zoneId) subjectFilters.push({ subjectScopeType: SummaryScopeType.ZONE, subjectScopeId: zoneId });
    const stateId = stateSeatId(user);
    if (stateId) subjectFilters.push({ subjectScopeType: SummaryScopeType.STATE, subjectScopeId: stateId });
    const regionId = regionalSeatId(user);
    if (regionId) subjectFilters.push({ subjectScopeType: SummaryScopeType.REGION, subjectScopeId: regionId });

    const rows = await this.prisma.reportingFollowup.findMany({
      where: {
        ...(query.status ? { status: query.status as ReportingFollowupStatus } : {}),
        ...(this.isHq(user)
          ? {}
          : {
              OR: [
                ...ownerFilters,
                ...subjectFilters,
                { acknowledgedById: user.id },
                { escalatedById: user.id },
                { closedById: user.id },
              ],
            }),
      },
      include: followupInclude,
      orderBy: [{ lateAfter: "desc" }, { updatedAt: "desc" }],
      take: 150,
    });
    return {
      items: await Promise.all(rows.map((row) => this.mapFollowup(row, user))),
      counts: {
        open: rows.filter((row) => row.status !== ReportingFollowupStatus.CLOSED).length,
        late: rows.filter((row) => row.status === ReportingFollowupStatus.LATE).length,
      },
    };
  }

  private async findForAction(user: AuthUser, id: string) {
    const row = await this.prisma.reportingFollowup.findUnique({
      where: { id },
      include: followupInclude,
    });
    if (!row) throw new NotFoundException("Reporting follow-up not found");
    if (!this.ownsScope(user, row.ownerScopeType, row.ownerScopeId)) {
      throw new ForbiddenException("Only the pastor following up this report can act");
    }
    if (TERMINAL.has(row.status)) {
      throw new BadRequestException("This reporting follow-up is already closed");
    }
    return row;
  }

  async get(user: AuthUser, id: string) {
    await this.syncCurrent();
    const row = await this.prisma.reportingFollowup.findUnique({
      where: { id },
      include: followupInclude,
    });
    if (!row) throw new NotFoundException("Reporting follow-up not found");
    const canSee =
      this.isHq(user) ||
      this.ownsScope(user, row.ownerScopeType, row.ownerScopeId) ||
      this.subjectOwnedByUser(user, row) ||
      [row.acknowledgedById, row.escalatedById, row.closedById].includes(user.id);
    if (!canSee) throw new ForbiddenException("Insufficient permissions");
    return this.mapFollowup(row, user);
  }

  async acknowledge(user: AuthUser, id: string) {
    const row = await this.findForAction(user, id);
    const updated = await this.prisma.reportingFollowup.update({
      where: { id: row.id },
      data: {
        status: ReportingFollowupStatus.ACKNOWLEDGED,
        acknowledgedById: user.id,
        acknowledgedAt: new Date(),
      },
      include: followupInclude,
    });
    return this.mapFollowup(updated, user);
  }

  private async ownerChain(row: {
    cycleType: ReportingCycleType;
    subjectScopeType: SummaryScopeType;
    subjectScopeId: string;
  }): Promise<Array<[SummaryScopeType, string | null]>> {
    if (row.cycleType === ReportingCycleType.WEEKLY_B1) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: row.subjectScopeId },
        include: { state: { select: { id: true, regionId: true } } },
      });
      if (!branch) return [];
      return [
        [SummaryScopeType.DISTRICT, branch.districtId],
        [SummaryScopeType.ZONE, branch.zoneId],
        [SummaryScopeType.STATE, branch.stateId],
        [SummaryScopeType.REGION, branch.state?.regionId ?? null],
      ];
    }
    if (row.subjectScopeType === SummaryScopeType.ZONE) {
      const zone = await this.prisma.zone.findUnique({
        where: { id: row.subjectScopeId },
        include: { state: { select: { id: true, regionId: true } } },
      });
      return zone
        ? [
            [SummaryScopeType.STATE, zone.stateId],
            [SummaryScopeType.REGION, zone.state?.regionId ?? null],
          ]
        : [];
    }
    if (row.subjectScopeType === SummaryScopeType.STATE) {
      const state = await this.prisma.state.findUnique({
        where: { id: row.subjectScopeId },
        select: { regionId: true },
      });
      return state ? [[SummaryScopeType.REGION, state.regionId]] : [];
    }
    return [];
  }

  async escalate(user: AuthUser, id: string, escalationNote?: string) {
    const row = await this.findForAction(user, id);
    if (row.ownerScopeType === SummaryScopeType.HQ) {
      throw new BadRequestException("HQ is the final escalation level");
    }
    const chain = await this.ownerChain(row);
    const currentIndex = chain.findIndex(([scopeType]) => scopeType === row.ownerScopeType);
    const candidates = chain.slice(Math.max(0, currentIndex + 1));
    const next = await this.firstManned(candidates);
    if (next.scopeType === row.ownerScopeType && next.scopeId === row.ownerScopeId) {
      throw new BadRequestException("No higher territorial level is available");
    }
    const updated = await this.prisma.reportingFollowup.update({
      where: { id: row.id },
      data: {
        status: ReportingFollowupStatus.ESCALATED,
        ownerScopeType: next.scopeType,
        ownerScopeId: next.scopeId,
        escalatedById: user.id,
        escalatedAt: new Date(),
        escalationNote: escalationNote?.trim() || null,
      },
      include: followupInclude,
    });
    await this.notifyOwner(
      next,
      "Late report escalated to you",
      `${row.subjectLabel} has an unfiled ${row.cycleType === ReportingCycleType.WEEKLY_B1 ? "weekly B1" : "monthly B4"} report for ${row.periodKey}.`,
    );
    return this.mapFollowup(updated, user);
  }

  async close(user: AuthUser, id: string, closureNote: string) {
    const row = await this.findForAction(user, id);
    const note = closureNote.trim();
    if (!note) throw new BadRequestException("Closure note is required");
    const updated = await this.prisma.reportingFollowup.update({
      where: { id: row.id },
      data: {
        status: ReportingFollowupStatus.CLOSED,
        closureReason: ReportingClosureReason.MANUAL,
        closureNote: note,
        closedById: user.id,
        closedAt: new Date(),
      },
      include: followupInclude,
    });
    return this.mapFollowup(updated, user);
  }
}

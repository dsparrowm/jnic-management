import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DirectorateOffice,
  NotificationType,
  Prisma,
  Role,
  TemplateLevel,
  TemplateReportAction,
  TemplateReportStatus,
} from "@repo/database";
import { PrismaService } from "../prisma/prisma.service";
import { AuthUser } from "../common/auth.types";
import {
  ResubmitTemplateReportDto,
  ReviewTemplateReportDto,
  SubmitTemplateReportDto,
} from "./dto/report-templates.dto";

const DESK_OFFICES = new Set<DirectorateOffice>([
  DirectorateOffice.DESK_HEAD,
  DirectorateOffice.DEPUTY_DESK_HEAD,
]);
const DIRECTORATE_OFFICES = new Set<DirectorateOffice>([
  DirectorateOffice.DIRECTOR,
  DirectorateOffice.DEPUTY_DIRECTOR,
  DirectorateOffice.SECRETARY,
]);

/** "DIRECTOR" -> "as Director" — seat context shown on due-report cards. */
function seatLabel(office: DirectorateOffice): string {
  const words = office.toLowerCase().replace(/_/g, " ");
  return `as ${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** Status each reviewer writes when they act on a report of a given level. */
const REVIEW_WRITES: Record<TemplateLevel, Record<string, { status: TemplateReportStatus }>> = {
  UNIT: {
    DESK: { status: TemplateReportStatus.DESK_REVIEWED },
    DIRECTORATE: { status: TemplateReportStatus.DIRECTOR_REVIEWED },
  },
  DESK: {
    DIRECTORATE: { status: TemplateReportStatus.DIRECTOR_REVIEWED },
  },
  DIRECTORATE: {
    RESIDENT: { status: TemplateReportStatus.RESIDENT_REVIEWED },
  },
  COUNCIL: {
    SENIOR: { status: TemplateReportStatus.SENIOR_REVIEWED },
  },
};

type ReportScope = {
  serviceUnitId?: string;
  deskId?: string;
  label: string;
  unitName?: string;
  branchName?: string;
  branchAddress?: string | null;
  stateName?: string;
};

const reportInclude = {
  template: { include: { directorate: { select: { name: true } } } },
  serviceUnit: { include: { unitType: true, branch: true } },
  desk: true,
  submittedBy: { select: { id: true, name: true, role: true } },
  reviews: {
    include: { actor: { select: { id: true, name: true, role: true } } },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.TemplateReportInclude;

@Injectable()
export class ReportTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  private async seatsFor(user: AuthUser) {
    const [units, assignment] = await Promise.all([
      this.prisma.serviceUnit.findMany({
        where: { coordinatorId: user.id },
        include: {
          unitType: { include: { directorate: true } },
          branch: {
            select: {
              id: true,
              name: true,
              address: true,
              state: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.directorateAssignment.findUnique({
        where: { userId: user.id },
        include: { directorate: true, desk: true },
      }),
    ]);
    return { units, assignment };
  }

  /** Templates the caller can submit, with their scope options and this period's state. */
  async mine(user: AuthUser) {
    const { units, assignment } = await this.seatsFor(user);
    const directorateIds = new Set<string>();
    units.forEach((u) => directorateIds.add(u.unitType.directorateId));
    if (assignment?.isActive) directorateIds.add(assignment.directorateId);

    const templates = await this.prisma.reportTemplate.findMany({
      where: { active: true, directorateId: { in: [...directorateIds] } },
      include: { directorate: { select: { id: true, name: true } } },
      orderBy: [{ directorateId: "asc" }, { code: "asc" }],
    });

    const isHq =
      user.role === Role.SENIOR_PASTOR || user.role === Role.RESIDENT_PASTOR;

    return templates
      .map((t) => {
        const scopes: ReportScope[] = [];
        if (t.level === TemplateLevel.UNIT) {
          units
            .filter((u) => u.unitType.directorateId === t.directorateId)
            .forEach((u) =>
              scopes.push({
                serviceUnitId: u.id,
                label: `${u.unitType.name} — ${u.branch.name}`,
                unitName: u.unitType.name,
                branchName: u.branch.name,
                branchAddress: u.branch.address,
                stateName: u.branch.state.name,
              }),
            );
        } else if (t.level === TemplateLevel.DESK) {
          if (
            assignment?.isActive &&
            assignment.directorateId === t.directorateId &&
            assignment.deskId &&
            DESK_OFFICES.has(assignment.office)
          ) {
            scopes.push({ deskId: assignment.deskId, label: assignment.desk!.name });
          }
        } else if (t.level === TemplateLevel.DIRECTORATE) {
          if (
            assignment?.isActive &&
            assignment.directorateId === t.directorateId &&
            DIRECTORATE_OFFICES.has(assignment.office)
          ) {
            scopes.push({ label: seatLabel(assignment.office) });
          }
        } else if (t.level === TemplateLevel.COUNCIL) {
          if (
            assignment?.isActive &&
            assignment.directorateId === t.directorateId &&
            (DIRECTORATE_OFFICES.has(assignment.office) || isHq)
          ) {
            scopes.push({
              label: isHq && !DIRECTORATE_OFFICES.has(assignment.office)
                ? "as HQ reviewer"
                : seatLabel(assignment.office),
            });
          }
        }
        return { ...t, scopes };
      })
      .filter((t) => t.scopes.length > 0);
  }

  async submit(user: AuthUser, templateId: string, dto: SubmitTemplateReportDto) {
    const template = await this.prisma.reportTemplate.findUnique({
      where: { id: templateId },
    });
    if (!template?.active) throw new NotFoundException("Template not found");

    const allowed = await this.mine(user);
    const mine = allowed.find((t) => t.id === templateId);
    if (!mine) throw new ForbiddenException("You cannot submit this report");

    const scope = dto.scope ?? {};
    const match = mine.scopes.find(
      (s) =>
        (!s.serviceUnitId || s.serviceUnitId === scope.serviceUnitId) &&
        (!s.deskId || s.deskId === scope.deskId) &&
        (!s.serviceUnitId || s.serviceUnitId === scope.serviceUnitId),
    );
    if (!match) throw new ForbiddenException("Scope not in your assignment");

    let branchId: string | null = null;
    let unitDeskId: string | null = null;
    if (scope.serviceUnitId) {
      const unit = await this.prisma.serviceUnit.findUnique({
        where: { id: scope.serviceUnitId },
        include: { unitType: true },
      });
      if (!unit || unit.coordinatorId !== user.id)
        throw new ForbiddenException("Not your unit");
      branchId = unit.branchId;
      unitDeskId = unit.unitType.deskId;
    }

    const report = await this.prisma.templateReport.create({
      data: {
        templateId,
        directorateId: template.directorateId,
        deskId: scope.deskId ?? unitDeskId,
        serviceUnitId: scope.serviceUnitId ?? null,
        branchId,
        periodKey: dto.periodKey,
        data: dto.data as Prisma.InputJsonValue,
        status: TemplateReportStatus.SUBMITTED,
        submittedById: user.id,
      },
      include: { template: true },
    });

    await this.notifyReviewers(report.id);
    return report;
  }

  /** Reports waiting on the caller's seat. */
  async reviewQueue(user: AuthUser) {
    const { units, assignment } = await this.seatsFor(user);
    void units;
    const or: Prisma.TemplateReportWhereInput[] = [];

    if (assignment?.isActive) {
      if (DESK_OFFICES.has(assignment.office) && assignment.deskId) {
        or.push({
          directorateId: assignment.directorateId,
          deskId: assignment.deskId,
          status: TemplateReportStatus.SUBMITTED,
          template: { level: TemplateLevel.UNIT },
        });
      }
      if (DIRECTORATE_OFFICES.has(assignment.office)) {
        or.push(
          {
            directorateId: assignment.directorateId,
            status: TemplateReportStatus.DESK_REVIEWED,
            template: { level: TemplateLevel.UNIT },
          },
          {
            directorateId: assignment.directorateId,
            status: TemplateReportStatus.SUBMITTED,
            template: { level: TemplateLevel.DESK },
          },
        );
      }
    }
    if (user.role === Role.RESIDENT_PASTOR) {
      or.push({
        status: TemplateReportStatus.SUBMITTED,
        template: { level: TemplateLevel.DIRECTORATE },
      });
    }
    if (user.role === Role.SENIOR_PASTOR) {
      or.push({
        status: TemplateReportStatus.SUBMITTED,
        template: { level: TemplateLevel.COUNCIL },
      });
    }
    if (!or.length) return [];

    return this.prisma.templateReport.findMany({
      where: { OR: or },
      include: reportInclude,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  private reviewerFor(
    report: { template: { level: TemplateLevel }; status: TemplateReportStatus; directorateId: string; deskId: string | null },
    user: AuthUser,
    assignment: { isActive: boolean; directorateId: string; deskId: string | null; office: DirectorateOffice } | null,
  ): "DESK" | "DIRECTORATE" | "RESIDENT" | "SENIOR" | null {
    const inDirectorate = assignment?.isActive && assignment.directorateId === report.directorateId;
    if (
      report.template.level === TemplateLevel.UNIT &&
      report.status === TemplateReportStatus.SUBMITTED &&
      inDirectorate &&
      DESK_OFFICES.has(assignment!.office) &&
      assignment!.deskId === report.deskId
    )
      return "DESK";
    if (
      inDirectorate &&
      DIRECTORATE_OFFICES.has(assignment!.office) &&
      ((report.template.level === TemplateLevel.UNIT &&
        report.status === TemplateReportStatus.DESK_REVIEWED) ||
        (report.template.level === TemplateLevel.DESK &&
          report.status === TemplateReportStatus.SUBMITTED))
    )
      return "DIRECTORATE";
    if (
      report.template.level === TemplateLevel.DIRECTORATE &&
      report.status === TemplateReportStatus.SUBMITTED &&
      user.role === Role.RESIDENT_PASTOR
    )
      return "RESIDENT";
    if (
      report.template.level === TemplateLevel.COUNCIL &&
      report.status === TemplateReportStatus.SUBMITTED &&
      user.role === Role.SENIOR_PASTOR
    )
      return "SENIOR";
    return null;
  }

  private async findReport(id: string) {
    const report = await this.prisma.templateReport.findUnique({
      where: { id },
      include: reportInclude,
    });
    if (!report) throw new NotFoundException("Report not found");
    return report;
  }

  async getReport(user: AuthUser, reportId: string) {
    const report = await this.findReport(reportId);
    const { assignment } = await this.seatsFor(user);
    const reviewer = this.reviewerFor(report, user, assignment);
    const acted = report.reviews.some((review) => review.actorId === user.id);
    const canView =
      report.submittedById === user.id ||
      reviewer !== null ||
      acted ||
      user.role === Role.SENIOR_PASTOR ||
      user.role === Role.RESIDENT_PASTOR;
    if (!canView) throw new ForbiddenException("Insufficient permissions");
    return {
      ...report,
      actionable: reviewer !== null,
      reviewerSeat: reviewer,
      canCorrect: report.submittedById === user.id && report.status === TemplateReportStatus.RETURNED,
    };
  }

  async review(user: AuthUser, reportId: string, dto: ReviewTemplateReportDto) {
    const report = await this.findReport(reportId);
    const { assignment } = await this.seatsFor(user);
    const reviewer = this.reviewerFor(report, user, assignment);
    if (!reviewer) {
      throw new ForbiddenException("This report is not awaiting your review");
    }

    const action = dto.action ?? "REVIEW";
    const note = dto.note?.trim() || null;
    if (action === "RETURN" && !note) {
      throw new BadRequestException("Explain what must be corrected before returning the report");
    }

    const next = action === "RETURN"
      ? TemplateReportStatus.RETURNED
      : REVIEW_WRITES[report.template.level][reviewer].status;
    const updated = await this.prisma.templateReport.update({
      where: { id: reportId },
      data: {
        status: next,
        reviews: {
          create: {
            actorId: user.id,
            action: action === "RETURN" ? TemplateReportAction.RETURNED : TemplateReportAction.REVIEWED,
            note,
          },
        },
      },
      include: reportInclude,
    });

    await this.prisma.notification.create({
      data: {
        userId: report.submittedById,
        type: NotificationType.ROLLUP_FORWARDED,
        title: action === "RETURN"
          ? `${updated.template.name} returned for correction`
          : `${updated.template.name} reviewed`,
        body: action === "RETURN"
          ? `Correction requested: ${note}`
          : `Your ${updated.template.code} report was marked ${next
              .toLowerCase()
              .replace("_", " ")}.${note ? ` Note: ${note}` : ""}`,
        metadata: { templateReportId: reportId, route: `/directorate-report/${reportId}` },
      },
    });
    if (action !== "RETURN") await this.notifyReviewers(reportId);
    return this.getReport(user, reportId);
  }

  async resubmit(user: AuthUser, reportId: string, dto: ResubmitTemplateReportDto) {
    const report = await this.findReport(reportId);
    if (report.submittedById !== user.id) {
      throw new ForbiddenException("Only the submitter can correct this report");
    }
    if (report.status !== TemplateReportStatus.RETURNED) {
      throw new BadRequestException("Only a returned report can be corrected and resubmitted");
    }
    await this.prisma.templateReport.update({
      where: { id: reportId },
      data: {
        data: dto.data as Prisma.InputJsonValue,
        status: TemplateReportStatus.SUBMITTED,
        reviews: {
          create: {
            actorId: user.id,
            action: TemplateReportAction.RESUBMITTED,
          },
        },
      },
    });
    await this.notifyReviewers(reportId);
    return this.getReport(user, reportId);
  }

  async myReports(user: AuthUser) {
    return this.prisma.templateReport.findMany({
      where: { submittedById: user.id },
      include: reportInclude,
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  private async notifyReviewers(reportId: string) {
    const report = await this.prisma.templateReport.findUnique({
      where: { id: reportId },
      include: { template: { include: { directorate: true } } },
    });
    if (!report) return;
    const { level } = report.template;

    let userIds: string[] = [];
    if (report.status === TemplateReportStatus.SUBMITTED && level === TemplateLevel.UNIT) {
      const heads = await this.prisma.directorateAssignment.findMany({
        where: {
          directorateId: report.directorateId,
          deskId: report.deskId,
          isActive: true,
          office: { in: [DirectorateOffice.DESK_HEAD, DirectorateOffice.DEPUTY_DESK_HEAD] },
        },
        select: { userId: true },
      });
      userIds = heads.map((h) => h.userId);
    } else if (
      (report.status === TemplateReportStatus.DESK_REVIEWED && level === TemplateLevel.UNIT) ||
      (report.status === TemplateReportStatus.SUBMITTED && level === TemplateLevel.DESK)
    ) {
      const directors = await this.prisma.directorateAssignment.findMany({
        where: {
          directorateId: report.directorateId,
          isActive: true,
          office: {
            in: [DirectorateOffice.DIRECTOR, DirectorateOffice.DEPUTY_DIRECTOR, DirectorateOffice.SECRETARY],
          },
        },
        select: { userId: true },
      });
      userIds = directors.map((d) => d.userId);
    } else if (
      report.status === TemplateReportStatus.SUBMITTED &&
      level === TemplateLevel.DIRECTORATE
    ) {
      const residents = await this.prisma.user.findMany({
        where: { role: Role.RESIDENT_PASTOR, status: "ACTIVE" },
        select: { id: true },
      });
      userIds = residents.map((r) => r.id);
    } else if (
      report.status === TemplateReportStatus.SUBMITTED &&
      level === TemplateLevel.COUNCIL
    ) {
      const seniors = await this.prisma.user.findMany({
        where: { role: Role.SENIOR_PASTOR, status: "ACTIVE" },
        select: { id: true },
      });
      userIds = seniors.map((s) => s.id);
    }

    if (!userIds.length) return;
    await this.prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: NotificationType.ROLLUP_FORWARDED,
        title: `${report.template.name} awaiting review`,
        body: `${report.template.directorate.name} · ${report.periodKey} was submitted.`,
        metadata: { templateReportId: report.id, route: `/directorate-report/${report.id}` },
      })),
    });
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  NotificationType,
  Prisma,
  Role as DbRole,
  SummaryScopeType,
  TerritorialEscalationKind,
  TerritorialEscalationStatus,
} from "@repo/database";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import {
  districtSeatId,
  regionalSeatId,
  seatRoles,
  stateSeatId,
  zonalSeatId,
} from "../common/scope-seats";
import { PrismaService } from "../prisma/prisma.service";
import type { ListEscalationsDto } from "./dto/escalations.dto";

const HQ_SCOPE_ID = "hq";
const TERMINAL = new Set<TerritorialEscalationStatus>([
  TerritorialEscalationStatus.RESOLVED,
  TerritorialEscalationStatus.CLOSED,
]);

const escalationInclude = {
  report: {
    select: {
      id: true,
      weekOf: true,
      serviceDate: true,
      submittedById: true,
      branch: {
        select: {
          id: true,
          name: true,
          districtId: true,
          zoneId: true,
          stateId: true,
          state: { select: { id: true, name: true, regionId: true } },
          zone: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
        },
      },
    },
  },
  acknowledgedBy: { select: { id: true, name: true } },
  resolvedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
  escalatedBy: { select: { id: true, name: true } },
} satisfies Prisma.TerritorialEscalationInclude;

type EscalationWithRelations = Prisma.TerritorialEscalationGetPayload<{
  include: typeof escalationInclude;
}>;

type BranchRoute = {
  districtId: string | null;
  zoneId: string | null;
  stateId: string;
  state: { regionId: string | null } | null;
};

@Injectable()
export class EscalationsService {
  constructor(private readonly prisma: PrismaService) {}

  private isHq(user: AuthUser): boolean {
    return user.role === Role.SENIOR_PASTOR || user.role === Role.RESIDENT_PASTOR;
  }

  private async scopeManned(
    scopeType: SummaryScopeType,
    scopeId: string,
  ): Promise<boolean> {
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

  private async routeScope(
    branch: BranchRoute,
    start: SummaryScopeType = SummaryScopeType.DISTRICT,
  ): Promise<{ scopeType: SummaryScopeType; scopeId: string }> {
    if (start === SummaryScopeType.HQ) {
      return { scopeType: SummaryScopeType.HQ, scopeId: HQ_SCOPE_ID };
    }
    const order: Array<[SummaryScopeType, string | null]> = [
      [SummaryScopeType.DISTRICT, branch.districtId],
      [SummaryScopeType.ZONE, branch.zoneId],
      [SummaryScopeType.STATE, branch.stateId],
      [SummaryScopeType.REGION, branch.state?.regionId ?? null],
    ];
    const startIndex = order.findIndex(([type]) => type === start);
    for (const [scopeType, scopeId] of order.slice(Math.max(0, startIndex))) {
      if (scopeId && (await this.scopeManned(scopeType, scopeId))) {
        return { scopeType, scopeId };
      }
    }
    return { scopeType: SummaryScopeType.HQ, scopeId: HQ_SCOPE_ID };
  }

  private ownsScope(
    user: AuthUser,
    scopeType: SummaryScopeType,
    scopeId: string,
  ): boolean {
    // HQ is the final territorial authority and may intervene at any level.
    if (this.isHq(user)) return true;
    if (scopeType === SummaryScopeType.HQ) return false;
    if (scopeType === SummaryScopeType.DISTRICT) return districtSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.ZONE) return zonalSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.STATE) return stateSeatId(user) === scopeId;
    if (scopeType === SummaryScopeType.REGION) return regionalSeatId(user) === scopeId;
    return false;
  }

  private mapEscalation(row: EscalationWithRelations, user?: AuthUser) {
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      content: row.content,
      currentScopeType: row.currentScopeType,
      currentScopeId: row.currentScopeId,
      actionable: user ? this.ownsScope(user, row.currentScopeType, row.currentScopeId) : false,
      report: {
        id: row.report.id,
        weekOf: row.report.weekOf.toISOString(),
        serviceDate: row.report.serviceDate.toISOString(),
      },
      branch: {
        id: row.report.branch.id,
        name: row.report.branch.name,
        districtName: row.report.branch.district?.name ?? null,
        zoneName: row.report.branch.zone?.name ?? null,
        stateName: row.report.branch.state?.name ?? null,
      },
      acknowledgedByName: row.acknowledgedBy?.name ?? null,
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      resolutionNote: row.resolutionNote,
      resolvedByName: row.resolvedBy?.name ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      closureNote: row.closureNote,
      closedByName: row.closedBy?.name ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      escalationNote: row.escalationNote,
      escalatedByName: row.escalatedBy?.name ?? null,
      escalatedAt: row.escalatedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Create or refresh one actionable item for each non-empty B1 escalation field. */
  async syncReport(reportId: string): Promise<void> {
    const report = await this.prisma.weeklyReport.findUnique({
      where: { id: reportId },
      include: {
        branch: {
          include: {
            state: { select: { id: true, regionId: true } },
          },
        },
      },
    });
    if (!report) return;

    const fields: Array<[TerritorialEscalationKind, string | null]> = [
      [TerritorialEscalationKind.PASTORAL_ISSUE, report.pastoralIssues],
      [TerritorialEscalationKind.PRAYER_SUPPORT, report.prayerRequests],
    ];
    for (const [kind, value] of fields) {
      const content = value?.trim() ?? "";
      const unique = { reportId_kind: { reportId, kind } };
      if (!content) {
        await this.prisma.territorialEscalation.deleteMany({
          where: { reportId, kind, status: TerritorialEscalationStatus.OPEN },
        });
        await this.prisma.territorialEscalation.updateMany({
          where: {
            reportId,
            kind,
            status: { in: [TerritorialEscalationStatus.ACKNOWLEDGED, TerritorialEscalationStatus.ESCALATED] },
          },
          data: {
            status: TerritorialEscalationStatus.CLOSED,
            closureNote: "Removed from the source weekly report",
            closedAt: new Date(),
          },
        });
        continue;
      }
      const existing = await this.prisma.territorialEscalation.findUnique({ where: unique });
      if (existing) {
        await this.prisma.territorialEscalation.update({
          where: unique,
          data: { content },
        });
        continue;
      }
      const scope = await this.routeScope(report.branch);
      await this.prisma.territorialEscalation.create({
        data: {
          reportId,
          branchId: report.branchId,
          kind,
          content,
          currentScopeType: scope.scopeType,
          currentScopeId: scope.scopeId,
        },
      });
      await this.notifyScope(
        scope.scopeType,
        scope.scopeId,
        "New territorial care need",
        `${report.branch.name}: ${kind === TerritorialEscalationKind.PASTORAL_ISSUE ? "pastoral issue" : "prayer/support request"} raised in the weekly report.`,
      );
    }
  }

  private async backfillMissingEscalations(): Promise<void> {
    const reports = await this.prisma.weeklyReport.findMany({
      where: {
        OR: [
          { pastoralIssues: { not: null } },
          { prayerRequests: { not: null } },
        ],
        territorialEscalation: { none: {} },
      },
      select: { id: true },
      take: 100,
    });
    for (const report of reports) {
      await this.syncReport(report.id);
    }
  }

  async list(user: AuthUser, query: ListEscalationsDto) {
    await this.backfillMissingEscalations();
    const scopeFilters: Prisma.TerritorialEscalationWhereInput[] = [];
    const seats: Array<[SummaryScopeType, string | null]> = [
      [SummaryScopeType.DISTRICT, districtSeatId(user)],
      [SummaryScopeType.ZONE, zonalSeatId(user)],
      [SummaryScopeType.STATE, stateSeatId(user)],
      [SummaryScopeType.REGION, regionalSeatId(user)],
    ];
    for (const [scopeType, scopeId] of seats) {
      if (scopeId) scopeFilters.push({ currentScopeType: scopeType, currentScopeId: scopeId });
    }

    const where: Prisma.TerritorialEscalationWhereInput = {
      ...(query.status ? { status: query.status as TerritorialEscalationStatus } : {}),
      ...(this.isHq(user)
        ? {}
        : {
            OR: [
              ...scopeFilters,
              ...(user.branchId ? [{ branchId: user.branchId }] : []),
              { acknowledgedById: user.id },
              { resolvedById: user.id },
              { closedById: user.id },
              { escalatedById: user.id },
            ],
          }),
    };
    const items = await this.prisma.territorialEscalation.findMany({
      where,
      include: escalationInclude,
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 100,
    });
    return {
      items: items.map((item) => this.mapEscalation(item, user)),
      counts: {
        open: items.filter((item) => !TERMINAL.has(item.status)).length,
        resolved: items.filter((item) => item.status === TerritorialEscalationStatus.RESOLVED).length,
      },
    };
  }

  private async findForAction(user: AuthUser, id: string) {
    const row = await this.prisma.territorialEscalation.findUnique({
      where: { id },
      include: escalationInclude,
    });
    if (!row) throw new NotFoundException("Escalation not found");
    if (!this.ownsScope(user, row.currentScopeType, row.currentScopeId)) {
      throw new ForbiddenException("Only the pastor responsible for this level can act");
    }
    if (TERMINAL.has(row.status)) {
      throw new BadRequestException("This escalation is already closed");
    }
    return row;
  }

  async get(user: AuthUser, id: string) {
    const row = await this.prisma.territorialEscalation.findUnique({
      where: { id },
      include: escalationInclude,
    });
    if (!row) throw new NotFoundException("Escalation not found");
    const canSee =
      this.isHq(user) ||
      this.ownsScope(user, row.currentScopeType, row.currentScopeId) ||
      (user.branchId != null && user.branchId === row.branchId) ||
      [row.acknowledgedById, row.resolvedById, row.closedById, row.escalatedById].includes(user.id);
    if (!canSee) throw new ForbiddenException("Insufficient permissions");
    return this.mapEscalation(row, user);
  }

  async acknowledge(user: AuthUser, id: string) {
    const row = await this.findForAction(user, id);
    const updated = await this.prisma.territorialEscalation.update({
      where: { id: row.id },
      data: {
        status: TerritorialEscalationStatus.ACKNOWLEDGED,
        acknowledgedById: user.id,
        acknowledgedAt: new Date(),
      },
      include: escalationInclude,
    });
    return this.mapEscalation(updated, user);
  }

  async resolve(user: AuthUser, id: string, resolutionNote: string) {
    const row = await this.findForAction(user, id);
    const note = resolutionNote.trim();
    if (!note) throw new BadRequestException("Resolution note is required");
    const updated = await this.prisma.territorialEscalation.update({
      where: { id: row.id },
      data: {
        status: TerritorialEscalationStatus.RESOLVED,
        resolutionNote: note,
        resolvedById: user.id,
        resolvedAt: new Date(),
      },
      include: escalationInclude,
    });
    return this.mapEscalation(updated, user);
  }

  async close(user: AuthUser, id: string, closureNote?: string) {
    const row = await this.findForAction(user, id);
    const updated = await this.prisma.territorialEscalation.update({
      where: { id: row.id },
      data: {
        status: TerritorialEscalationStatus.CLOSED,
        closureNote: closureNote?.trim() || null,
        closedById: user.id,
        closedAt: new Date(),
      },
      include: escalationInclude,
    });
    return this.mapEscalation(updated, user);
  }

  private async notifyScope(
    scopeType: SummaryScopeType,
    scopeId: string,
    title: string,
    body: string,
  ) {
    let users: Array<{ id: string }> = [];
    if (scopeType === SummaryScopeType.HQ) {
      users = await this.prisma.user.findMany({
        where: { role: { in: [DbRole.SENIOR_PASTOR, DbRole.RESIDENT_PASTOR] }, status: "ACTIVE" },
        select: { id: true },
      });
    } else {
      const config: Partial<Record<SummaryScopeType, [DbRole, Prisma.UserWhereInput]>> = {
        [SummaryScopeType.DISTRICT]: [DbRole.DISTRICT_PASTOR, { districtId: scopeId }],
        [SummaryScopeType.ZONE]: [DbRole.ZONAL_PASTOR, { zoneId: scopeId }],
        [SummaryScopeType.STATE]: [DbRole.STATE_PASTOR, { stateId: scopeId }],
        [SummaryScopeType.REGION]: [DbRole.REGIONAL_PASTOR, { regionId: scopeId }],
      };
      const entry = config[scopeType];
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
        type: NotificationType.ESCALATION_UPDATE,
        title,
        body,
      })),
    });
  }

  async escalate(user: AuthUser, id: string, escalationNote?: string) {
    const row = await this.findForAction(user, id);
    if (row.currentScopeType === SummaryScopeType.HQ) {
      throw new BadRequestException("HQ is the final escalation level");
    }
    const start =
      row.currentScopeType === SummaryScopeType.DISTRICT
        ? SummaryScopeType.ZONE
        : row.currentScopeType === SummaryScopeType.ZONE
          ? SummaryScopeType.STATE
          : row.currentScopeType === SummaryScopeType.STATE
            ? SummaryScopeType.REGION
            : SummaryScopeType.HQ;
    const next = await this.routeScope(row.report.branch, start);
    if (next.scopeType === row.currentScopeType && next.scopeId === row.currentScopeId) {
      throw new BadRequestException("No higher territorial level is available");
    }
    const updated = await this.prisma.territorialEscalation.update({
      where: { id: row.id },
      data: {
        status: TerritorialEscalationStatus.ESCALATED,
        currentScopeType: next.scopeType,
        currentScopeId: next.scopeId,
        escalatedById: user.id,
        escalatedAt: new Date(),
        escalationNote: escalationNote?.trim() || null,
      },
      include: escalationInclude,
    });
    await this.notifyScope(
      next.scopeType,
      next.scopeId,
      "Territorial escalation needs attention",
      `${row.report.branch.name}: ${row.kind === TerritorialEscalationKind.PASTORAL_ISSUE ? "pastoral issue" : "prayer/support request"} escalated upward.`,
    );
    return this.mapEscalation(updated, user);
  }
}

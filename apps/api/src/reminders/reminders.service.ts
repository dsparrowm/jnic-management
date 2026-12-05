import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import {
  NotificationType,
  Prisma,
  Role,
  SummaryScopeType,
} from "@repo/database";
import { computeWeekOf, getTodayInLagos, parseReportDate } from "@repo/types";
import { seatRoles } from "../common/scope-seats";
import { PrismaService } from "../prisma/prisma.service";
import { ReportingFollowupsService } from "../reporting-followups/reporting-followups.service";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}


@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reportingFollowups: ReportingFollowupsService,
  ) {}

  /** Mon 11:00 — B1 weekly reports are due at noon; nudge unfilled branch pastors. */
  @Cron("0 11 * * 1")
  async remindWeeklyReports() {
    const weekOf = computeWeekOf(getTodayInLagos());
    const reported = await this.prisma.weeklyReport.findMany({
      where: { weekOf: parseReportDate(weekOf) },
      select: { branchId: true },
    });
    const reportedIds = new Set(reported.map((r) => r.branchId));
    const pastors = await this.prisma.user.findMany({
      where: {
        role: Role.BRANCH_PASTOR,
        status: "ACTIVE",
        branchId: { not: null },
      },
      select: { id: true, branchId: true },
    });
    const due = pastors.filter((p) => p.branchId && !reportedIds.has(p.branchId));
    await this.notify(
      due.map((p) => p.id),
      "Weekly report due at noon",
      "Your branch's weekly report (B1) is due today at 12:00. Submit it from the Weekly tab.",
    );
    this.logger.log(`weekly reminder: ${due.length} branch pastors nudged`);
  }

  /** Hourly lifecycle sync: create due rows, mark late rows, and close filed reports. */
  @Cron(CronExpression.EVERY_HOUR)
  async syncReportingFollowups() {
    await this.reportingFollowups.syncCurrent();
  }

  /** 3rd of month, 09:00 — monthly directorate reports (D-forms) are due. */
  @Cron("0 9 3 * *")
  async remindDirectorateReports() {
    const seated = await this.prisma.user.findMany({
      where: {
        status: "ACTIVE",
        OR: [
          { directorateAssignment: { isActive: true } },
          { coordinatedUnits: { some: {} } },
        ],
      },
      select: { id: true },
    });
    await this.notify(
      seated.map((u) => u.id),
      "Monthly directorate reports due",
      "Your monthly directorate reports (D-forms) were due on the 3rd. File yours under Weekly → Directorate duties.",
    );
    this.logger.log(
      `directorate reminder: ${seated.length} seated users nudged`,
    );
  }

  /** 7th of month, 09:00 — B4 territory filings due from zonal/state/regional pastors. */
  @Cron("0 9 7 * *")
  async remindTerritoryFilings() {
    const [nowYear, currentMonth] = getTodayInLagos().split("-").map(Number);
    const month = currentMonth === 1 ? 12 : currentMonth - 1;
    const year = currentMonth === 1 ? nowYear - 1 : nowYear;
    type SeatUser = {
      id: string;
      role: Role;
      zoneId: string | null;
      stateId: string | null;
      regionId: string | null;
    };
    const scopes: Array<{
      scopeType: SummaryScopeType;
      role: Role;
      label: string;
      scopeId: (u: SeatUser) => string | null;
    }> = [
      { scopeType: SummaryScopeType.ZONE, role: Role.ZONAL_PASTOR, label: "zonal", scopeId: (u) => u.zoneId },
      { scopeType: SummaryScopeType.STATE, role: Role.STATE_PASTOR, label: "state", scopeId: (u) => u.stateId },
      { scopeType: SummaryScopeType.REGION, role: Role.REGIONAL_PASTOR, label: "regional", scopeId: (u) => u.regionId },
    ];
    const [filed, pastors] = await Promise.all([
      this.prisma.monthlySummary.findMany({
        where: {
          scopeType: { in: scopes.map((scope) => scope.scopeType) },
          month,
          year,
          filedAt: { not: null },
        },
        select: { scopeType: true, scopeId: true },
      }),
      this.prisma.user.findMany({
        where: {
          role: { in: [...new Set(scopes.flatMap((scope) => seatRoles(scope.role)))] },
          status: "ACTIVE",
        },
        select: { id: true, role: true, zoneId: true, stateId: true, regionId: true },
      }),
    ]);
    const filedIds = new Set(filed.map((f) => `${f.scopeType}:${f.scopeId}`));
    const dueByUser = new Map<string, Set<string>>();
    for (const scope of scopes) {
      const allowedRoles = seatRoles(scope.role);
      for (const pastor of pastors) {
        if (!allowedRoles.includes(pastor.role)) continue;
        const id = scope.scopeId(pastor);
        if (!id || filedIds.has(`${scope.scopeType}:${id}`)) continue;
        const existing = dueByUser.get(pastor.id) ?? new Set<string>();
        existing.add(scope.label);
        dueByUser.set(pastor.id, existing);
      }
    }
    for (const [userId, labels] of dueByUser) {
      const hierarchyOrder = { regional: 0, state: 1, zonal: 2 } as Record<string, number>;
      const sorted = [...labels].sort((a, b) => hierarchyOrder[a] - hierarchyOrder[b]);
      const body = sorted.length === 1
        ? `Your ${sorted[0]} consolidated territory report (B4) is due today, the 7th. File it from Monthly reports.`
        : `You have ${sorted.length} consolidated territory reports (B4) due today: ${sorted.join(", ")}. File each one from Monthly reports.`;
      await this.notify([userId], "Territory report (B4) due today", body);
    }
    this.logger.log(`territory reminder: ${dueByUser.size} pastors nudged`);
  }

  private async notify(userIds: string[], title: string, body: string) {
    if (userIds.length === 0) return;
    const today = startOfDay(new Date());
    const already = await this.prisma.notification.findMany({
      where: {
        userId: { in: userIds },
        type: NotificationType.REPORT_MISSED,
        title,
        createdAt: { gte: today },
      },
      select: { userId: true },
    });
    const alreadyIds = new Set(already.map((n) => n.userId));
    const data: Prisma.NotificationCreateManyInput[] = userIds
      .filter((id) => !alreadyIds.has(id))
      .map((userId) => ({
        userId,
        type: NotificationType.REPORT_MISSED,
        title,
        body,
      }));
    if (data.length > 0) {
      await this.prisma.notification.createMany({ data });
    }
  }
}

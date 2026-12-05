import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import {
  ReportingFollowupsService,
  monthlyFollowupDates,
  weeklyFollowupDates,
} from "./reporting-followups.service";

function authUser(overrides: Partial<AuthUser>): AuthUser {
  return {
    id: "user-1",
    email: "pastor@example.com",
    name: "Test Pastor",
    role: Role.ZONAL_PASTOR,
    status: "ACTIVE",
    title: null,
    regionId: null,
    stateId: null,
    zoneId: null,
    districtId: null,
    branchId: null,
    profilePicUrl: null,
    ...overrides,
  };
}

function followupRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "followup-1",
    cycleType: "WEEKLY_B1",
    status: "LATE",
    subjectScopeType: "BRANCH",
    subjectScopeId: "branch-1",
    subjectLabel: "VI Main",
    periodKey: "2026-11-29",
    dueAt: new Date("2026-11-30T11:00:00Z"),
    lateAfter: new Date("2026-11-30T22:59:59Z"),
    ownerScopeType: "ZONE",
    ownerScopeId: "zone-1",
    acknowledgedById: null,
    escalatedById: null,
    closedById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

test("weekly B1 due and late boundaries match the Lagos reporting deadline", () => {
  const dates = weeklyFollowupDates("2026-12-06");
  assert.equal(dates.dueAt.toISOString(), "2026-12-07T11:00:00.000Z");
  assert.equal(dates.lateAfter.toISOString(), "2026-12-07T22:59:59.000Z");
});

test("monthly B4 is due on the seventh and late after that Lagos day closes", () => {
  const dates = monthlyFollowupDates(11, 2026);
  assert.equal(dates.dueAt.toISOString(), "2026-12-07T08:00:00.000Z");
  assert.equal(dates.lateAfter.toISOString(), "2026-12-07T22:59:59.000Z");
});

test("only the current follow-up owner can acknowledge a late report", async () => {
  const updates: Array<Record<string, unknown>> = [];
  const row = followupRow();
  const prisma = {
    reportingFollowup: {
      findUnique: async () => row,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        return { ...row, ...(args.data as Record<string, unknown>) };
      },
    },
    zone: { findUnique: async () => ({ name: "Victoria Island" }) },
  } as unknown as PrismaService;
  const service = new ReportingFollowupsService(prisma);

  await assert.rejects(
    service.acknowledge(authUser({ zoneId: "zone-2" }), "followup-1"),
    /Only the pastor following up/,
  );
  await service.acknowledge(authUser({ zoneId: "zone-1" }), "followup-1");
  assert.equal((updates[0].data as Record<string, unknown>).status, "ACKNOWLEDGED");
});

test("escalation skips unmanned levels and moves the follow-up upward", async () => {
  const updates: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const row = followupRow();
  const prisma = {
    reportingFollowup: {
      findUnique: async () => row,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        return { ...row, ...(args.data as Record<string, unknown>) };
      },
    },
    branch: {
      findUnique: async () => ({
        id: "branch-1",
        districtId: "district-1",
        zoneId: "zone-1",
        stateId: "state-1",
        state: { id: "state-1", regionId: "region-1" },
      }),
    },
    zone: { findUnique: async () => ({ name: "Victoria Island" }) },
    state: { findUnique: async () => ({ name: "Lagos State" }) },
    user: {
      count: async (args: Record<string, unknown>) => {
        const where = args.where as Record<string, unknown>;
        return where.stateId === "state-1" ? 1 : 0;
      },
      findMany: async () => [{ id: "state-user" }],
    },
    notification: {
      createMany: async (args: Record<string, unknown>) => {
        notifications.push(args);
        return { count: 1 };
      },
    },
  } as unknown as PrismaService;
  const service = new ReportingFollowupsService(prisma);

  await service.escalate(authUser({ zoneId: "zone-1" }), "followup-1", "Still unfiled");

  const data = updates[0].data as Record<string, unknown>;
  assert.equal(data.status, "ESCALATED");
  assert.equal(data.ownerScopeType, "STATE");
  assert.equal(data.ownerScopeId, "state-1");
  assert.equal(notifications.length, 1);
});

test("manual closure requires an explanation", async () => {
  const row = followupRow();
  const prisma = {
    reportingFollowup: {
      findUnique: async () => row,
      update: async () => row,
    },
  } as unknown as PrismaService;
  const service = new ReportingFollowupsService(prisma);

  await assert.rejects(
    service.close(authUser({ zoneId: "zone-1" }), "followup-1", "   "),
    /Closure note is required/,
  );
});

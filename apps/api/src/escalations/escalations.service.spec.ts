import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { EscalationsService } from "./escalations.service";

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

test("sync routes new weekly needs to the nearest manned territorial scope", async () => {
  const creates: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const report = {
    id: "report-1",
    branchId: "branch-1",
    pastoralIssues: "Family needs support",
    prayerRequests: "Pray for converts",
    branch: {
      id: "branch-1",
      name: "VI Main",
      districtId: "district-1",
      zoneId: "zone-1",
      stateId: "state-1",
      state: { id: "state-1", regionId: "region-1" },
    },
  };
  const prisma = {
    weeklyReport: { findUnique: async () => report },
    territorialEscalation: {
      findUnique: async () => null,
      create: async (args: Record<string, unknown>) => {
        creates.push(args);
        return args.data;
      },
      deleteMany: async () => ({ count: 0 }),
      update: async () => null,
    },
    user: {
      count: async (args: Record<string, unknown>) => {
        const where = args.where as Record<string, unknown>;
        return where.zoneId === "zone-1" ? 1 : 0;
      },
      findMany: async () => [{ id: "zonal-user" }],
    },
    notification: {
      createMany: async (args: Record<string, unknown>) => {
        notifications.push(args);
        return { count: 1 };
      },
    },
  } as unknown as PrismaService;
  const service = new EscalationsService(prisma);

  await service.syncReport("report-1");

  assert.equal(creates.length, 2);
  assert.equal((creates[0].data as Record<string, unknown>).currentScopeType, "ZONE");
  assert.equal((creates[0].data as Record<string, unknown>).currentScopeId, "zone-1");
  assert.equal(notifications.length, 2);
});

test("only the current scope owner can acknowledge an escalation", async () => {
  const updates: Array<Record<string, unknown>> = [];
  const row = {
    id: "esc-1",
    status: "OPEN",
    currentScopeType: "ZONE",
    currentScopeId: "zone-1",
    branchId: "branch-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    report: {
      id: "report-1",
      weekOf: new Date(),
      serviceDate: new Date(),
      branch: { id: "branch-1", name: "VI Main", state: null, zone: null, district: null },
    },
  };
  const prisma = {
    territorialEscalation: {
      findUnique: async () => row,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        return { ...row, ...(args.data as Record<string, unknown>) };
      },
    },
  } as unknown as PrismaService;
  const service = new EscalationsService(prisma);

  await assert.rejects(
    service.acknowledge(authUser({ zoneId: "zone-2" }), "esc-1"),
    /Only the pastor responsible/,
  );
  await service.acknowledge(authUser({ zoneId: "zone-1" }), "esc-1");
  assert.equal((updates[0].data as Record<string, unknown>).status, "ACKNOWLEDGED");
});

test("resolution requires a meaningful note", async () => {
  const row = {
    id: "esc-1",
    status: "ACKNOWLEDGED",
    currentScopeType: "STATE",
    currentScopeId: "state-1",
    branchId: "branch-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    report: {
      id: "report-1",
      weekOf: new Date(),
      serviceDate: new Date(),
      branch: { id: "branch-1", name: "VI Main", state: null, zone: null, district: null },
    },
  };
  const prisma = {
    territorialEscalation: {
      findUnique: async () => row,
      update: async () => row,
    },
  } as unknown as PrismaService;
  const service = new EscalationsService(prisma);

  await assert.rejects(
    service.resolve(authUser({ role: Role.STATE_PASTOR, stateId: "state-1" }), "esc-1", "   "),
    /Resolution note is required/,
  );
});

test("HQ can act as final territorial authority", async () => {
  const updates: Array<Record<string, unknown>> = [];
  const row = {
    id: "esc-hq",
    status: "OPEN",
    currentScopeType: "ZONE",
    currentScopeId: "zone-1",
    branchId: "branch-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    report: {
      id: "report-1",
      weekOf: new Date(),
      serviceDate: new Date(),
      branch: { id: "branch-1", name: "VI Main", state: null, zone: null, district: null },
    },
  };
  const prisma = {
    territorialEscalation: {
      findUnique: async () => row,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        return { ...row, ...(args.data as Record<string, unknown>) };
      },
    },
  } as unknown as PrismaService;
  const service = new EscalationsService(prisma);

  await service.acknowledge(authUser({ role: Role.RESIDENT_PASTOR }), "esc-hq");
  assert.equal((updates[0].data as Record<string, unknown>).status, "ACKNOWLEDGED");
});

import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { SummariesService } from "./summaries.service";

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

function serviceWithSummary(summary: Record<string, unknown>) {
  const updates: Array<Record<string, unknown>> = [];
  const prisma = {
    monthlySummary: {
      findUnique: async () => summary,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        return { ...summary, ...(args.data as Record<string, unknown>) };
      },
    },
  } as unknown as PrismaService;

  return {
    service: new SummariesService(prisma),
    updates,
  };
}

test("an approved zone aggregate can still receive its B4 filing", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-1",
    scopeType: "ZONE",
    scopeId: "zone-1",
    status: "APPROVED",
    newChurches: 0,
    welfareNote: null,
    plansNote: null,
  });

  await service.fileMonthlySummary(
    authUser({ zoneId: "zone-1" }),
    "summary-1",
    { newChurches: 2, welfareNote: "Welfare stable", plansNote: "Plant one outreach" },
  );

  assert.equal(updates.length, 1);
  assert.equal((updates[0].data as Record<string, unknown>).newChurches, 2);
  assert.equal((updates[0].data as Record<string, unknown>).filedById, "user-1");
});

test("an approved HQ summary cannot be re-filed", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-hq",
    scopeType: "HQ",
    scopeId: "hq",
    status: "APPROVED",
    newChurches: 0,
    welfareNote: null,
    plansNote: null,
  });

  await assert.rejects(
    service.fileMonthlySummary(
      authUser({ role: Role.RESIDENT_PASTOR }),
      "summary-hq",
      { welfareNote: "Too late" },
    ),
    /Approved national summaries cannot be re-filed/,
  );
  assert.equal(updates.length, 0);
});

test("a pastor cannot file another zone's B4", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-1",
    scopeType: "ZONE",
    scopeId: "zone-2",
    status: "PENDING",
    newChurches: 0,
    welfareNote: null,
    plansNote: null,
  });

  await assert.rejects(
    service.fileMonthlySummary(
      authUser({ zoneId: "zone-1" }),
      "summary-1",
      { welfareNote: "Wrong scope" },
    ),
    /Only the scope's pastor files its B4 report/,
  );
  assert.equal(updates.length, 0);
});

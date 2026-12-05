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

test("monthly aggregation creates regional summaries from branch reports", async () => {
  const upserts: Array<Record<string, unknown>> = [];
  const report = {
    weekOf: new Date(Date.UTC(2026, 11, 6)),
    branchId: "branch-1",
    branch: {
      id: "branch-1",
      name: "VI Main Campus",
      zoneId: "zone-1",
      stateId: "state-1",
      state: { id: "state-1", name: "Lagos State", regionId: "region-1" },
      zone: {
        id: "zone-1",
        name: "Victoria Island",
        stateId: "state-1",
        state: { id: "state-1", name: "Lagos State", regionId: "region-1" },
      },
    },
    attendance: {
      adultCount: 0,
      teenageCount: 0,
      childrenCount: 10,
      menCount: 20,
      womenCount: 30,
      youthCount: 15,
      firstTimeVisitors: 4,
      newConverts: 2,
    },
    finance: { tithe: 100000, offering: 50000, other: 10000, currency: "NGN" },
  };
  const prisma = {
    weeklyReport: {
      findMany: async () => [report],
    },
    monthlySummary: {
      findUnique: async () => null,
      upsert: async (args: Record<string, unknown>) => {
        upserts.push(args);
        return args.create;
      },
    },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);

  await (service as unknown as {
    computeMonthlySummaries(month: number, year: number): Promise<unknown>;
  }).computeMonthlySummaries(12, 2026);

  const scopeTypes = upserts.map((entry) => {
    const where = entry.where as {
      scopeType_scopeId_month_year: { scopeType: string; scopeId: string };
    };
    return `${where.scopeType_scopeId_month_year.scopeType}:${where.scopeType_scopeId_month_year.scopeId}`;
  });
  assert.ok(scopeTypes.includes("REGION:region-1"));
  assert.ok(scopeTypes.includes("STATE:state-1"));
  assert.ok(scopeTypes.includes("ZONE:zone-1"));

  const regional = upserts.find((entry) => {
    const where = entry.where as {
      scopeType_scopeId_month_year: { scopeType: string };
    };
    return where.scopeType_scopeId_month_year.scopeType === "REGION";
  });
  const create = regional?.create as Record<string, unknown>;
  assert.equal(create.totalMen, 20);
  assert.equal(create.totalWomen, 30);
  assert.equal(create.totalYouth, 15);
  assert.equal(create.totalChildren, 10);
  assert.equal(create.totalVisitors, 4);
  assert.equal(create.totalConverts, 2);
  assert.equal(create.totalTithe, 100000);
});

test("state pastors see their own state and incoming zonal filings only", async () => {
  const prisma = {
    zone: {
      findMany: async () => [{ id: "zone-1", name: "Victoria Island" }],
    },
    state: { findMany: async () => [] },
    region: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);

  const scopes = await (service as unknown as {
    getVisibleScopeFilters(user: AuthUser): Promise<Array<Record<string, unknown>>>;
  }).getVisibleScopeFilters(authUser({ role: Role.STATE_PASTOR, stateId: "state-1" }));

  assert.deepEqual(
    scopes.map((scope) => [scope.scopeType, scope.scopeId, scope.relation]),
    [
      ["STATE", "state-1", "own"],
      ["ZONE", "zone-1", "incoming"],
    ],
  );
});

test("regional pastors see their own region and incoming state filings only", async () => {
  const prisma = {
    zone: { findMany: async () => [] },
    state: {
      findMany: async () => [{ id: "state-1", name: "Lagos State" }],
    },
    region: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);

  const scopes = await (service as unknown as {
    getVisibleScopeFilters(user: AuthUser): Promise<Array<Record<string, unknown>>>;
  }).getVisibleScopeFilters(authUser({ role: Role.REGIONAL_PASTOR, regionId: "region-1" }));

  assert.deepEqual(
    scopes.map((scope) => [scope.scopeType, scope.scopeId, scope.relation]),
    [
      ["REGION", "region-1", "own"],
      ["STATE", "state-1", "incoming"],
    ],
  );
});

test("HQ sees national plus incoming regional and ungrouped-state filings", async () => {
  const prisma = {
    zone: { findMany: async () => [] },
    state: {
      findMany: async () => [{ id: "state-ungrouped", name: "Ungrouped State" }],
    },
    region: {
      findMany: async () => [{ id: "region-1", name: "National Region" }],
    },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);

  const scopes = await (service as unknown as {
    getVisibleScopeFilters(user: AuthUser): Promise<Array<Record<string, unknown>>>;
  }).getVisibleScopeFilters(authUser({ role: Role.RESIDENT_PASTOR }));

  assert.deepEqual(
    scopes.map((scope) => [scope.scopeType, scope.scopeId, scope.relation]),
    [
      ["HQ", "hq", "own"],
      ["REGION", "region-1", "incoming"],
      ["STATE", "state-ungrouped", "incoming"],
    ],
  );
});

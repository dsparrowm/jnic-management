import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { SummariesService, monthlyFilingOpen } from "./summaries.service";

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
    month: 11,
    year: 2026,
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
    month: 11,
    year: 2026,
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
    month: 11,
    year: 2026,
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

test("B4 filing persists the complete management-document fields", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-full",
    scopeType: "STATE",
    scopeId: "state-1",
    status: "APPROVED",
    month: 11,
    year: 2026,
    newChurches: 0,
    newMembers: 0,
    pastorTransfers: 0,
    pastorVacancies: 0,
    welfareCasesOpen: 0,
    welfareCasesResolved: 0,
  });

  await service.fileMonthlySummary(
    authUser({ role: Role.STATE_PASTOR, stateId: "state-1" }),
    "summary-full",
    {
      newChurches: 2,
      newMembers: 18,
      outreachNote: "Two outreach cells opened",
      pastorTransfers: 1,
      pastorVacancies: 2,
      personnelNote: "One transfer in; two branch seats vacant",
      welfareCasesOpen: 3,
      welfareCasesResolved: 1,
      welfareNote: "Three welfare cases open",
      challengesNote: "Need workers for follow-up",
      supportRequestNote: "Request training support from HQ",
      sensitiveNote: "Confidential discipline matter under review",
      plansNote: "Plant one outreach next quarter",
    },
  );

  const data = updates[0].data as Record<string, unknown>;
  assert.equal(data.newMembers, 18);
  assert.equal(data.outreachNote, "Two outreach cells opened");
  assert.equal(data.pastorTransfers, 1);
  assert.equal(data.pastorVacancies, 2);
  assert.equal(data.personnelNote, "One transfer in; two branch seats vacant");
  assert.equal(data.welfareCasesOpen, 3);
  assert.equal(data.welfareCasesResolved, 1);
  assert.equal(data.challengesNote, "Need workers for follow-up");
  assert.equal(data.supportRequestNote, "Request training support from HQ");
  assert.equal(data.sensitiveNote, "Confidential discipline matter under review");
});

test("omitted B4 notes preserve previously saved values", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-partial",
    scopeType: "ZONE",
    scopeId: "zone-1",
    status: "PENDING",
    month: 11,
    year: 2026,
    newChurches: 1,
    welfareNote: "Existing welfare note",
    sensitiveNote: "Existing sensitive note",
  });

  await service.fileMonthlySummary(
    authUser({ zoneId: "zone-1" }),
    "summary-partial",
    { newChurches: 2 },
  );

  const data = updates[0].data as Record<string, unknown>;
  assert.equal(data.newChurches, 2);
  assert.equal(data.welfareNote, "Existing welfare note");
  assert.equal(data.sensitiveNote, "Existing sensitive note");
});


test("monthly B4 filing opens only after the month ends", () => {
  assert.equal(monthlyFilingOpen(11, 2026, new Date("2026-11-30T23:59:59Z")), false);
  assert.equal(monthlyFilingOpen(11, 2026, new Date("2026-12-01T00:00:00Z")), true);
});

test("an incomplete month cannot be filed early", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-current",
    scopeType: "ZONE",
    scopeId: "zone-1",
    status: "PENDING",
    month: 12,
    year: 2099,
    newChurches: 0,
  });

  await assert.rejects(
    service.fileMonthlySummary(
      authUser({ zoneId: "zone-1" }),
      "summary-current",
      { welfareNote: "Too early" },
    ),
    /B4 filing opens after the month ends/,
  );
  assert.equal(updates.length, 0);
});

test("annual consolidation aggregates approved monthly data for the caller's highest territory", async () => {
  const rows = [
    {
      month: 1,
      year: 2025,
      totalAdult: 22,
      totalTeenage: 4,
      totalChildren: 5,
      totalMen: 10,
      totalWomen: 12,
      totalYouth: 4,
      totalVisitors: 2,
      totalConverts: 1,
      totalTithe: 500,
      totalOffering: 1000,
      totalOther: 0,
      currency: "NGN",
      newChurches: 1,
      newMembers: 3,
      pastorTransfers: 1,
      pastorVacancies: 2,
      welfareCasesOpen: 2,
      welfareCasesResolved: 1,
      filedAt: new Date("2025-02-05"),
      filedBy: { name: "Zonal Pastor" },
    },
    {
      month: 2,
      year: 2025,
      totalAdult: 42,
      totalTeenage: 6,
      totalChildren: 7,
      totalMen: 20,
      totalWomen: 22,
      totalYouth: 6,
      totalVisitors: 4,
      totalConverts: 2,
      totalTithe: 700,
      totalOffering: 1300,
      totalOther: 100,
      currency: "NGN",
      newChurches: 2,
      newMembers: 5,
      pastorTransfers: 0,
      pastorVacancies: 1,
      welfareCasesOpen: 1,
      welfareCasesResolved: 2,
      filedAt: null,
      filedBy: null,
    },
  ];
  const findManyArgs: Array<Record<string, unknown>> = [];
  const prisma = {
    monthlySummary: {
      findMany: async (args: Record<string, unknown>) => {
        findManyArgs.push(args);
        return rows;
      },
    },
    zone: { findUnique: async () => ({ name: "Victoria Island" }) },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);
  (service as unknown as { computeMonthlySummaries: () => Promise<unknown> }).computeMonthlySummaries =
    async () => ({ reports: [] });

  const result = await service.getAnnualConsolidation(
    authUser({ zoneId: "zone-1" }),
    2025,
  );

  const where = findManyArgs[0].where as Record<string, unknown>;
  assert.equal(where.scopeType, "ZONE");
  assert.equal(where.scopeId, "zone-1");
  assert.equal(where.status, "APPROVED");
  assert.equal(result.scopeName, "Victoria Island");
  assert.equal(result.totals.attendance, 86);
  assert.equal(result.totals.converts, 3);
  assert.equal(result.totals.income, 3600);
  assert.equal(result.totals.newChurches, 3);
  assert.equal(result.totals.newMembers, 8);
  assert.equal(result.compliance.monthsDue, 12);
  assert.equal(result.compliance.monthsFiled, 1);
  assert.equal(result.months.length, 12);
  assert.equal(result.months[0].filed, true);
  assert.equal(result.months[1].hasApprovedData, true);
});

test("annual consolidation rejects branch-only authority", async () => {
  const service = new SummariesService({} as PrismaService);
  await assert.rejects(
    service.getAnnualConsolidation(authUser({ role: Role.BRANCH_PASTOR, branchId: "branch-1" }), 2025),
    /zonal or higher territorial authority/,
  );
});

test("an acting state seat can file its own state B4", async () => {
  const { service, updates } = serviceWithSummary({
    id: "summary-acting-state",
    scopeType: "STATE",
    scopeId: "state-acting",
    status: "APPROVED",
    month: 11,
    year: 2026,
    newChurches: 0,
    welfareNote: null,
    plansNote: null,
  });

  await service.fileMonthlySummary(
    authUser({ role: Role.REGIONAL_PASTOR, regionId: "region-1", stateId: "state-acting" }),
    "summary-acting-state",
    { welfareNote: "Acting state welfare stable" },
  );

  assert.equal(updates.length, 1);
  assert.equal((updates[0].data as Record<string, unknown>).filedById, "user-1");
});

test("dual-seat pastors see primary and acting own scopes plus correct incoming child scopes", async () => {
  const prisma = {
    zone: {
      findMany: async () => [{ id: "zone-1", name: "Victoria Island" }],
    },
    state: {
      findMany: async () => [
        { id: "state-acting", name: "Acting State" },
        { id: "state-other", name: "Other State" },
      ],
    },
    region: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new SummariesService(prisma);

  const scopes = await (service as unknown as {
    getVisibleScopeFilters(user: AuthUser): Promise<Array<Record<string, unknown>>>;
  }).getVisibleScopeFilters(
    authUser({ role: Role.REGIONAL_PASTOR, regionId: "region-1", stateId: "state-acting" }),
  );

  assert.deepEqual(
    scopes.map((scope) => [scope.scopeType, scope.scopeId, scope.relation]),
    [
      ["REGION", "region-1", "own"],
      ["STATE", "state-acting", "own"],
      ["STATE", "state-other", "incoming"],
      ["ZONE", "zone-1", "incoming"],
    ],
  );
});

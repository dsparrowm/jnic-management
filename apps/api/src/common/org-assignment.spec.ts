import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import { resolveAndValidateOrgAssignment } from "./org-assignment";
import type { PrismaService } from "../prisma/prisma.service";

const branch = {
  id: "branch-1",
  stateId: "state-1",
  zoneId: "zone-1",
  districtId: "district-1",
  district: { zoneId: "zone-1" },
};

const district = {
  id: "district-1",
  zoneId: "zone-1",
  zone: { stateId: "state-1", state: { id: "state-1", regionId: "region-1" } },
};

const zone = {
  id: "zone-1",
  stateId: "state-1",
  state: { id: "state-1", regionId: "region-1" },
};

const state = {
  id: "state-1",
  regionId: "region-1",
  region: { id: "region-1" },
};

const prisma = {
  branch: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === branch.id ? branch : null,
  },
  district: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === district.id ? district : null,
  },
  zone: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === zone.id ? zone : null,
  },
  state: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === state.id ? state : null,
  },
  region: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === "region-1" ? { id: "region-1" } : null,
  },
} as unknown as PrismaService;

test("zonal pastor home branch does not create an acting district seat", async () => {
  const resolved = await resolveAndValidateOrgAssignment(prisma, Role.ZONAL_PASTOR, {
    branchId: branch.id,
  });

  assert.deepEqual(resolved, {
    regionId: "region-1",
    stateId: "state-1",
    zoneId: "zone-1",
    districtId: null,
    branchId: branch.id,
  });
});

test("state pastor home branch does not create acting zone or district seats", async () => {
  const resolved = await resolveAndValidateOrgAssignment(prisma, Role.STATE_PASTOR, {
    branchId: branch.id,
  });

  assert.deepEqual(resolved, {
    regionId: "region-1",
    stateId: "state-1",
    zoneId: null,
    districtId: null,
    branchId: branch.id,
  });
});

test("regional pastor keeps optional home branch without lower acting seats", async () => {
  const resolved = await resolveAndValidateOrgAssignment(prisma, Role.REGIONAL_PASTOR, {
    branchId: branch.id,
  });

  assert.deepEqual(resolved, {
    regionId: "region-1",
    stateId: null,
    zoneId: null,
    districtId: null,
    branchId: branch.id,
  });
});

test("explicit lower acting seat survives alongside home branch", async () => {
  const resolved = await resolveAndValidateOrgAssignment(prisma, Role.ZONAL_PASTOR, {
    districtId: district.id,
    branchId: branch.id,
  });

  assert.equal(resolved.districtId, district.id);
  assert.equal(resolved.branchId, branch.id);
});

import assert from "node:assert/strict";
import test from "node:test";
import { DirectorateOffice, Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { CouncilService } from "./council.service";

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

test("council view access includes HQ, regional seats and directors only", () => {
  const service = new CouncilService({} as PrismaService);
  assert.equal(service.canView(authUser({ role: Role.RESIDENT_PASTOR })), true);
  assert.equal(service.canView(authUser({ role: Role.REGIONAL_PASTOR, regionId: "region-1" })), true);
  assert.equal(
    service.canView(authUser({ directorate: { directorateId: "d1", directorateName: "Missions Directorate", office: DirectorateOffice.DIRECTOR, deskId: null, deskName: null } })),
    true,
  );
  assert.equal(service.canView(authUser({ role: Role.ZONAL_PASTOR })), false);
});

test("administration secretariat can manage council minutes while ordinary directors cannot", async () => {
  const prisma = {
    directorateAssignment: {
      findFirst: async (args: Record<string, unknown>) => {
        const where = args.where as { userId: string };
        return where.userId === "secretary-user" ? { id: "seat-1" } : null;
      },
    },
  } as unknown as PrismaService;
  const service = new CouncilService(prisma);
  assert.equal(await service.canManage(authUser({ id: "secretary-user" })), true);
  assert.equal(await service.canManage(authUser({ id: "director-user" })), false);
  assert.equal(await service.canManage(authUser({ role: Role.RESIDENT_PASTOR })), true);
});

test("completing a council action requires a completion note", async () => {
  const row = {
    id: "action-1",
    ownerId: "owner-1",
    status: "IN_PROGRESS",
    completionNote: null,
    meeting: { quarter: 4, year: 2026 },
  };
  const prisma = {
    councilAction: {
      findUnique: async () => row,
    },
    directorateAssignment: {
      findFirst: async () => null,
    },
  } as unknown as PrismaService;
  const service = new CouncilService(prisma);
  await assert.rejects(
    service.updateAction(authUser({ id: "owner-1" }), "action-1", { status: "COMPLETED" }),
    /Completion note is required/,
  );
});

test("action owners cannot edit secretariat-controlled details", async () => {
  const row = {
    id: "action-1",
    ownerId: "owner-1",
    status: "OPEN",
    completionNote: null,
    meeting: { quarter: 4, year: 2026 },
  };
  const prisma = {
    councilAction: {
      findUnique: async () => row,
    },
    directorateAssignment: {
      findFirst: async () => null,
    },
  } as unknown as PrismaService;
  const service = new CouncilService(prisma);
  await assert.rejects(
    service.updateAction(authUser({ id: "owner-1" }), "action-1", { title: "Changed" }),
    /Only the council secretariat can edit action details/,
  );
});

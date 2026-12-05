import assert from "node:assert/strict";
import test from "node:test";
import {
  DirectorateOffice,
  NotificationType,
  TemplateLevel,
  TemplateReportAction,
  TemplateReportStatus,
} from "@repo/database";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import type { PrismaService } from "../prisma/prisma.service";
import { ReportTemplatesService } from "./report-templates.service";

function authUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: "director-1",
    email: "director@example.com",
    name: "Director Tester",
    role: Role.MEMBER,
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

function report(overrides: Record<string, unknown> = {}) {
  return {
    id: "report-1",
    templateId: "template-1",
    directorateId: "directorate-1",
    deskId: "desk-1",
    serviceUnitId: null,
    branchId: null,
    periodKey: "2025-11",
    data: { summary: "Initial" },
    status: TemplateReportStatus.SUBMITTED,
    submittedById: "submitter-1",
    createdAt: new Date("2026-12-01T08:00:00Z"),
    template: {
      id: "template-1",
      name: "Monthly Desk Report",
      code: "D3",
      level: TemplateLevel.DESK,
      directorate: { name: "Missions Directorate" },
    },
    desk: { id: "desk-1", name: "Evangelism and Outreach" },
    serviceUnit: null,
    submittedBy: { id: "submitter-1", name: "Desk Head Tester", role: Role.MEMBER },
    reviews: [],
    ...overrides,
  };
}

function serviceFixture(initial = report()) {
  const updates: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  let current: any = initial;
  const prisma = {
    serviceUnit: { findMany: async () => [] },
    directorateAssignment: {
      findUnique: async ({ where }: { where: { userId: string } }) =>
        where.userId === "director-1"
          ? {
              userId: "director-1",
              directorateId: "directorate-1",
              deskId: null,
              office: DirectorateOffice.DIRECTOR,
              isActive: true,
              directorate: { id: "directorate-1", name: "Missions Directorate" },
              desk: null,
            }
          : null,
      findMany: async () => [{ userId: "director-1" }],
    },
    templateReport: {
      findUnique: async () => current,
      update: async (args: Record<string, unknown>) => {
        updates.push(args);
        const data = args.data as Record<string, unknown>;
        current = {
          ...current,
          ...data,
          reviews: [
            ...(current.reviews as unknown[]),
            {
              id: `review-${updates.length}`,
              actorId: (data.reviews as { create: { actorId: string } }).create.actorId,
              action: (data.reviews as { create: { action: TemplateReportAction } }).create.action,
              note: (data.reviews as { create: { note?: string | null } }).create.note ?? null,
              createdAt: new Date("2026-12-05T10:00:00Z"),
              actor: { id: "director-1", name: "Director Tester", role: Role.MEMBER },
            },
          ],
        };
        return current;
      },
    },
    notification: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        notifications.push(data);
        return data;
      },
      createMany: async () => ({ count: 1 }),
    },
    directorateAssignmentNotifyUnused: undefined,
  } as unknown as PrismaService;
  return {
    service: new ReportTemplatesService(prisma),
    updates,
    notifications,
    getCurrent: () => current,
  };
}

test("returning a directorate report requires a correction note", async () => {
  const { service, updates } = serviceFixture();
  await assert.rejects(
    service.review(authUser(), "report-1", { action: "RETURN" }),
    /Explain what must be corrected/,
  );
  assert.equal(updates.length, 0);
});

test("returning creates an audit entry, notifies the submitter, and does not advance upward", async () => {
  const { service, updates, notifications } = serviceFixture();
  const result = await service.review(authUser(), "report-1", {
    action: "RETURN",
    note: "Correct the completion count.",
  });

  assert.equal((updates[0].data as Record<string, unknown>).status, TemplateReportStatus.RETURNED);
  const reviewCreate = ((updates[0].data as Record<string, unknown>).reviews as { create: Record<string, unknown> }).create;
  assert.equal(reviewCreate.action, TemplateReportAction.RETURNED);
  assert.equal(reviewCreate.note, "Correct the completion count.");
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, NotificationType.ROLLUP_FORWARDED);
  assert.equal(notifications[0].userId, "submitter-1");
  assert.match(String((notifications[0].metadata as Record<string, unknown>).route), /^\/directorate-report\/report-1/);
  assert.equal(result.status, TemplateReportStatus.RETURNED);
  assert.equal(result.actionable, false);
});

test("only the original submitter can correct a returned report", async () => {
  const returned = report({
    status: TemplateReportStatus.RETURNED,
    reviews: [
      {
        id: "review-return",
        actorId: "director-1",
        action: TemplateReportAction.RETURNED,
        note: "Correct it",
        createdAt: new Date(),
        actor: { id: "director-1", name: "Director Tester", role: Role.MEMBER },
      },
    ],
  });
  const { service } = serviceFixture(returned);
  await assert.rejects(
    service.resubmit(authUser({ id: "someone-else" }), "report-1", { data: { summary: "Wrong" } }),
    /Only the submitter can correct/,
  );
});

test("resubmitting a returned report resets it to submitted and records the audit event", async () => {
  const returned = report({
    status: TemplateReportStatus.RETURNED,
    reviews: [
      {
        id: "review-return",
        actorId: "director-1",
        action: TemplateReportAction.RETURNED,
        note: "Correct it",
        createdAt: new Date(),
        actor: { id: "director-1", name: "Director Tester", role: Role.MEMBER },
      },
    ],
  });
  const { service, updates } = serviceFixture(returned);
  const result = await service.resubmit(
    authUser({ id: "submitter-1", name: "Desk Head Tester" }),
    "report-1",
    { data: { summary: "Corrected" } },
  );

  const data = updates[0].data as Record<string, unknown>;
  assert.equal(data.status, TemplateReportStatus.SUBMITTED);
  assert.deepEqual(data.data, { summary: "Corrected" });
  assert.equal((data.reviews as { create: { action: TemplateReportAction } }).create.action, TemplateReportAction.RESUBMITTED);
  assert.equal(result.status, TemplateReportStatus.SUBMITTED);
});

test("unrelated users cannot read report detail or contents", async () => {
  const { service } = serviceFixture();
  await assert.rejects(
    service.getReport(authUser({ id: "zonal-1", role: Role.ZONAL_PASTOR }), "report-1"),
    /Insufficient permissions/,
  );
});

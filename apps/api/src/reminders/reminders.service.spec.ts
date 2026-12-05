import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/database";
import { PrismaService } from "../prisma/prisma.service";
import { ReportingFollowupsService } from "../reporting-followups/reporting-followups.service";
import { RemindersService } from "./reminders.service";

test("B4 reminders include acting seats without treating zonal ancestry as a state seat", async () => {
  const created: Array<{ userId: string; title: string; body: string }> = [];
  const prisma = {
    monthlySummary: {
      findMany: async () => [{ scopeType: "ZONE", scopeId: "zone-1" }],
    },
    user: {
      findMany: async () => [
        {
          id: "regional-user",
          role: Role.REGIONAL_PASTOR,
          regionId: "region-1",
          stateId: "state-acting",
          zoneId: null,
        },
        {
          id: "state-user",
          role: Role.STATE_PASTOR,
          regionId: "region-1",
          stateId: "state-primary",
          zoneId: null,
        },
        {
          id: "zonal-user",
          role: Role.ZONAL_PASTOR,
          regionId: "region-1",
          stateId: "state-primary",
          zoneId: "zone-1",
        },
      ],
    },
    notification: {
      findMany: async () => [],
      createMany: async ({ data }: { data: Array<{ userId: string; title: string; body: string }> }) => {
        created.push(...data);
        return { count: data.length };
      },
    },
  } as unknown as PrismaService;
  const service = new RemindersService(prisma, {} as ReportingFollowupsService);

  await service.remindTerritoryFilings();

  assert.equal(created.length, 2);
  const regionalNotice = created.find((item) => item.userId === "regional-user");
  assert.ok(regionalNotice);
  assert.match(regionalNotice.body, /2 consolidated territory reports/);
  assert.match(regionalNotice.body, /regional, state/);
  const stateNotice = created.find((item) => item.userId === "state-user");
  assert.ok(stateNotice);
  assert.match(stateNotice.body, /Your state consolidated territory report/);
  assert.equal(created.some((item) => item.userId === "zonal-user"), false);
});

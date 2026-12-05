import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@repo/types";
import type { AuthUser } from "./auth.types";
import { canActInRequiredRole } from "./guards/roles.guard";

function user(overrides: Partial<AuthUser>): AuthUser {
  return {
    id: "user-1",
    email: "user@example.com",
    name: "Test User",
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

test("higher pastors can act in lower scope seats they actually hold", () => {
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.ZONAL_PASTOR, districtId: "district-1" }),
      Role.DISTRICT_PASTOR,
    ),
    true,
  );
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.STATE_PASTOR, zoneId: "zone-1" }),
      Role.ZONAL_PASTOR,
    ),
    true,
  );
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.REGIONAL_PASTOR, stateId: "state-1" }),
      Role.STATE_PASTOR,
    ),
    true,
  );
});

test("higher pastors without the lower seat cannot act in it", () => {
  assert.equal(
    canActInRequiredRole(user({ role: Role.ZONAL_PASTOR }), Role.DISTRICT_PASTOR),
    false,
  );
  assert.equal(
    canActInRequiredRole(user({ role: Role.STATE_PASTOR }), Role.ZONAL_PASTOR),
    false,
  );
});

test("home branches do not make branch pastors acting scope pastors", () => {
  const branchPastor = user({
    role: Role.BRANCH_PASTOR,
    branchId: "branch-1",
    districtId: "district-1",
    zoneId: "zone-1",
  });
  assert.equal(canActInRequiredRole(branchPastor, Role.DISTRICT_PASTOR), false);
  assert.equal(canActInRequiredRole(branchPastor, Role.ZONAL_PASTOR), false);
});

test("non-scope roles never widen through acting seats", () => {
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.REGIONAL_PASTOR, stateId: "state-1" }),
      Role.ADMIN,
    ),
    false,
  );
  assert.equal(
    canActInRequiredRole(user({ role: Role.ADMIN }), Role.ADMIN),
    true,
  );
});


test("resident pastor can act only in lower seats explicitly held", () => {
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.RESIDENT_PASTOR, stateId: "state-1" }),
      Role.STATE_PASTOR,
    ),
    true,
  );
  assert.equal(
    canActInRequiredRole(user({ role: Role.RESIDENT_PASTOR }), Role.STATE_PASTOR),
    false,
  );
  assert.equal(
    canActInRequiredRole(
      user({ role: Role.RESIDENT_PASTOR, zoneId: "zone-1" }),
      Role.ZONAL_PASTOR,
    ),
    true,
  );
});

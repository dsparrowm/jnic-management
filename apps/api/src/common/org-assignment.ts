import { BadRequestException } from "@nestjs/common";
import {
  OrgAssignmentInput,
  ResolvedOrgAssignment,
  Role,
  validateOrgAssignmentStructure,
} from "@repo/types";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Resolves a person's territorial seat along the five-tier chain
 * Region -> State -> Zone -> District -> Branch, deriving every ancestor
 * id from the most specific entity supplied.
 */
export async function resolveAndValidateOrgAssignment(
  prisma: PrismaService,
  role: Role,
  input: OrgAssignmentInput,
): Promise<ResolvedOrgAssignment> {
  const requestedRegionId = input.regionId?.trim() || null;
  let regionId =
    role === Role.REGIONAL_PASTOR || role === Role.RESIDENT_PASTOR
      ? requestedRegionId
      : null;
  let stateId = input.stateId?.trim() || null;
  let zoneId = input.zoneId?.trim() || null;
  let districtId = input.districtId?.trim() || null;
  let branchId = input.branchId?.trim() || null;
  const requestedStateId = stateId;
  const requestedZoneId = zoneId;
  const requestedDistrictId = districtId;

  if (branchId) {
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      include: { zone: true, district: true },
    });
    if (!branch) {
      throw new BadRequestException("Branch not found");
    }

    if (districtId && branch.districtId && districtId !== branch.districtId) {
      throw new BadRequestException("District does not match selected branch");
    }
    if (zoneId && branch.zoneId && zoneId !== branch.zoneId) {
      throw new BadRequestException("Zone does not match selected branch");
    }
    if (stateId && stateId !== branch.stateId) {
      throw new BadRequestException("State does not match selected branch");
    }

    districtId = branch.districtId;
    zoneId = branch.district?.zoneId ?? branch.zoneId;
    stateId = branch.stateId;
  }

  if (districtId) {
    const district = await prisma.district.findUnique({
      where: { id: districtId },
      include: { zone: { include: { state: true } } },
    });
    if (!district) {
      throw new BadRequestException("District not found");
    }
    if (zoneId && zoneId !== district.zoneId) {
      throw new BadRequestException("Zone does not match selected district");
    }
    if (stateId && stateId !== district.zone.stateId) {
      throw new BadRequestException("State does not match selected district");
    }
    zoneId = district.zoneId;
    stateId = district.zone.stateId;
  }

  if (zoneId) {
    const zone = await prisma.zone.findUnique({
      where: { id: zoneId },
      include: { state: true },
    });
    if (!zone) {
      throw new BadRequestException("Zone not found");
    }
    if (stateId && stateId !== zone.stateId) {
      throw new BadRequestException("State does not match selected zone");
    }
    stateId = zone.stateId;
  }

  if (stateId) {
    const state = await prisma.state.findUnique({
      where: { id: stateId },
      include: { region: true },
    });
    if (!state) {
      throw new BadRequestException("State not found");
    }
    if (regionId && state.regionId && regionId !== state.regionId) {
      throw new BadRequestException("Region does not match selected state");
    }
    regionId = state.regionId;
  } else if (regionId) {
    const region = await prisma.region.findUnique({ where: { id: regionId } });
    if (!region) {
      throw new BadRequestException("Region not found");
    }
  }

  const structuralError = validateOrgAssignmentStructure(role, {
    regionId,
    stateId,
    zoneId,
    districtId,
    branchId,
  });
  if (structuralError) {
    throw new BadRequestException(structuralError);
  }

  // A person's role is their primary/highest territorial seat. Lower scope
  // ids are acting seats only when explicitly requested; never infer them
  // merely from a home branch or another lower seat's ancestry. Ancestor
  // relations remain available through the org entities themselves.
  const levelRank = {
    region: 2,
    state: 3,
    zone: 4,
    district: 5,
    branch: 6,
  } as const;
  const primaryRank: Partial<Record<Role, number>> = {
    [Role.RESIDENT_PASTOR]: 1,
    [Role.REGIONAL_PASTOR]: 2,
    [Role.STATE_PASTOR]: 3,
    [Role.ZONAL_PASTOR]: 4,
    [Role.DISTRICT_PASTOR]: 5,
    [Role.BRANCH_PASTOR]: 6,
  };
  const rank = primaryRank[role];
  if (rank !== undefined) {
    if (levelRank.region > rank) regionId = requestedRegionId;
    if (levelRank.state > rank) stateId = requestedStateId;
    if (levelRank.zone > rank) zoneId = requestedZoneId;
    if (levelRank.district > rank) districtId = requestedDistrictId;
  }

  return { regionId, stateId, zoneId, districtId, branchId };
}

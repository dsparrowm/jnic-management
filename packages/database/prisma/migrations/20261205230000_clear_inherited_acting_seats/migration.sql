-- Data cleanup for the primary-seat plus acting-seat semantic.
-- Before this release lower scope ids could be inherited from a home branch or
-- another lower selection. Those inherited ids are not acting seats. Clear
-- only ids below the user's primary/highest seat; primary and ancestor ids stay.

-- Zonal pastors may act as district pastors only by explicit post-release assignment.
UPDATE "User"
SET "districtId" = NULL
WHERE "role" = 'ZONAL_PASTOR';

-- State pastors may act in zones/districts only by explicit post-release assignment.
UPDATE "User"
SET "zoneId" = NULL,
    "districtId" = NULL
WHERE "role" = 'STATE_PASTOR';

-- Regional pastors may act in states/zones/districts only by explicit post-release assignment.
UPDATE "User"
SET "stateId" = NULL,
    "zoneId" = NULL,
    "districtId" = NULL
WHERE "role" = 'REGIONAL_PASTOR';

-- Resident pastors have no primary lower territorial seat; every lower seat is explicit.
UPDATE "User"
SET "regionId" = NULL,
    "stateId" = NULL,
    "zoneId" = NULL,
    "districtId" = NULL
WHERE "role" = 'RESIDENT_PASTOR';

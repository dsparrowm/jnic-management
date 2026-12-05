-- User-facing directorate report names. D-codes remain internal routing references;
-- people see the responsibility and cadence instead of memorising template codes.
UPDATE "ReportTemplate" SET "name" = 'Weekly Service Unit Report' WHERE "code" = 'D1';
UPDATE "ReportTemplate" SET "name" = 'Monthly Service Unit Report' WHERE "code" = 'D2';
UPDATE "ReportTemplate" SET "name" = 'Quarterly Council Review' WHERE "code" = 'D5';

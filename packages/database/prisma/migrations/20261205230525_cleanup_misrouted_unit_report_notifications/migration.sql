-- Remove legacy unit-report notifications sent to desk heads outside the
-- report's correct parent desk. The unit_type_desk_routing migration backfills
-- TemplateReport.deskId before this runs.
DELETE FROM "Notification" n
USING "TemplateReport" tr,
      "ReportTemplate" rt,
      "DirectorateAssignment" da
WHERE n.metadata->>'templateReportId' = tr.id
  AND rt.id = tr."templateId"
  AND rt.level = 'UNIT'
  AND da."userId" = n."userId"
  AND da."directorateId" = tr."directorateId"
  AND da.office IN ('DESK_HEAD', 'DEPUTY_DESK_HEAD')
  AND da."deskId" IS DISTINCT FROM tr."deskId";

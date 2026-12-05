-- Add the explicit parent desk for every branch unit type, backfill existing
-- seed data, then use it to route existing unit reports to the correct desk.
ALTER TABLE "BranchUnitType" ADD COLUMN "deskId" TEXT;

UPDATE "BranchUnitType" but
SET "deskId" = d.id
FROM "Desk" d
JOIN (
  VALUES
    ('Branch Secretary and Records Officer', 'Records and Registry'),
    ('Branch ICT and Data Officer', 'ICT and Data Systems'),
    ('Events and Calendar Coordinator', 'Events and Calendar'),
    ('Outreach Unit', 'Evangelism and Outreach'),
    ('Follow-up Unit', 'Follow-up and Discipleship'),
    ('Evangelism and Prayer Teams', 'Evangelism and Outreach'),
    ('Church Planting Team', 'Church Planting and Expansion'),
    ('Security and Protocol Unit', 'Security and Protocol'),
    ('SOP Champions and Compliance Officers (one per unit)', 'Compliance and Quality Assurance'),
    ('All service units and departments (SOP compliance)', 'Departments and Service Units Coordination'),
    ('Branch Treasurer and Financial Secretary', 'Treasury and Banking'),
    ('Branch Finance Committee', 'Budget and Planning'),
    ('Welfare and Benevolence Fund Team', 'Welfare and Benevolence Funds'),
    ('Project Fund Collectors', 'Accounting and Reporting'),
    ('Choir', 'Choirs and Music'),
    ('Sound Unit', 'Instrumentation and Sound'),
    ('Projection and Media Unit', 'Media and Projection'),
    ('School Campus Head (branch school)', 'School Management and Expansion'),
    ('Business Unit Manager (commission businesses)', 'Business Development and New Ventures'),
    ('Investment Liaison Officer', 'Investment Portfolio and Performance'),
    ('Branch Training and Discipleship Coordinator', 'Training and Academy'),
    ('Workers Welfare and Care Team', 'Pastoral Welfare and Care'),
    ('Ethics and Conduct Liaison', 'Ethics, Conduct and Discipline'),
    ('Branch Media Team (sound, camera, streaming)', 'Broadcast and Production'),
    ('Social Media Team', 'Digital and Social Media'),
    ('Publications Team (bulletin, tracts)', 'Publications and Public Relations'),
    ('Children''s Church', 'Children''s Church'),
    ('Teens Ministry', 'Teens Ministry'),
    ('Youth Ministry', 'Youth Ministry'),
    ('Men''s Fellowship', 'Men''s Fellowship'),
    ('Women''s Fellowship', 'Women''s Fellowship'),
    ('Branch Works and Facilities Team', 'Property, Land and Facilities Management'),
    ('Project Committee (new buildings)', 'Construction and Project Delivery'),
    ('Maintenance and Safety Officer', 'Safety and Building Standards')
) AS mapping(unit_name, desk_name)
  ON mapping.desk_name = d."name"
WHERE mapping.unit_name = but."name"
  AND d."directorateId" = but."directorateId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "BranchUnitType" WHERE "deskId" IS NULL) THEN
    RAISE EXCEPTION 'Every BranchUnitType must have a parent desk before unit_type_desk_routing can complete';
  END IF;
END $$;

ALTER TABLE "BranchUnitType" ALTER COLUMN "deskId" SET NOT NULL;

ALTER TABLE "BranchUnitType"
  ADD CONSTRAINT "BranchUnitType_deskId_fkey"
  FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "TemplateReport" tr
SET "deskId" = but."deskId"
FROM "ServiceUnit" su
JOIN "BranchUnitType" but ON but.id = su."unitTypeId"
WHERE tr."serviceUnitId" = su.id;

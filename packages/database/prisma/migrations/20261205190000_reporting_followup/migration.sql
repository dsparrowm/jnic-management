-- Reporting follow-up lifecycle for late/missed B1 and B4 filings.
CREATE TYPE "ReportingCycleType" AS ENUM ('WEEKLY_B1', 'MONTHLY_B4');
CREATE TYPE "ReportingFollowupStatus" AS ENUM ('DUE', 'LATE', 'ESCALATED', 'ACKNOWLEDGED', 'CLOSED');
CREATE TYPE "ReportingClosureReason" AS ENUM ('FILED', 'MANUAL');

CREATE TABLE "ReportingFollowup" (
  "id" TEXT NOT NULL,
  "cycleType" "ReportingCycleType" NOT NULL,
  "subjectScopeType" "SummaryScopeType" NOT NULL,
  "subjectScopeId" TEXT NOT NULL,
  "subjectLabel" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "lateAfter" TIMESTAMP(3) NOT NULL,
  "status" "ReportingFollowupStatus" NOT NULL DEFAULT 'DUE',
  "ownerScopeType" "SummaryScopeType" NOT NULL,
  "ownerScopeId" TEXT NOT NULL,
  "acknowledgedById" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "escalatedById" TEXT,
  "escalatedAt" TIMESTAMP(3),
  "escalationNote" TEXT,
  "closureReason" "ReportingClosureReason",
  "closureNote" TEXT,
  "closedById" TEXT,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ReportingFollowup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReportingFollowup_cycleType_subjectScopeType_subjectScopeId_periodKey_key" ON "ReportingFollowup"("cycleType", "subjectScopeType", "subjectScopeId", "periodKey");
CREATE INDEX "ReportingFollowup_ownerScopeType_ownerScopeId_status_idx" ON "ReportingFollowup"("ownerScopeType", "ownerScopeId", "status");
CREATE INDEX "ReportingFollowup_status_dueAt_idx" ON "ReportingFollowup"("status", "dueAt");

ALTER TABLE "ReportingFollowup"
  ADD CONSTRAINT "ReportingFollowup_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ReportingFollowup_escalatedById_fkey" FOREIGN KEY ("escalatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ReportingFollowup_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

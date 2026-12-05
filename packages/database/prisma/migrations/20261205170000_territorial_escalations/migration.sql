-- Territorial escalation workflow for pastoral issues and prayer/support requests.
CREATE TYPE "TerritorialEscalationKind" AS ENUM ('PASTORAL_ISSUE', 'PRAYER_SUPPORT');
CREATE TYPE "TerritorialEscalationStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'ESCALATED', 'RESOLVED', 'CLOSED');
ALTER TYPE "NotificationType" ADD VALUE 'ESCALATION_UPDATE';

CREATE TABLE "TerritorialEscalation" (
  "id" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "kind" "TerritorialEscalationKind" NOT NULL,
  "status" "TerritorialEscalationStatus" NOT NULL DEFAULT 'OPEN',
  "content" TEXT NOT NULL,
  "currentScopeType" "SummaryScopeType" NOT NULL,
  "currentScopeId" TEXT NOT NULL,
  "acknowledgedById" TEXT,
  "acknowledgedAt" TIMESTAMP(3),
  "resolutionNote" TEXT,
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "closureNote" TEXT,
  "closedById" TEXT,
  "closedAt" TIMESTAMP(3),
  "escalatedById" TEXT,
  "escalatedAt" TIMESTAMP(3),
  "escalationNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "TerritorialEscalation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TerritorialEscalation_reportId_kind_key" ON "TerritorialEscalation"("reportId", "kind");
CREATE INDEX "TerritorialEscalation_currentScopeType_currentScopeId_status_idx" ON "TerritorialEscalation"("currentScopeType", "currentScopeId", "status");
CREATE INDEX "TerritorialEscalation_branchId_status_idx" ON "TerritorialEscalation"("branchId", "status");

ALTER TABLE "TerritorialEscalation"
  ADD CONSTRAINT "TerritorialEscalation_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "WeeklyReport"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "TerritorialEscalation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "TerritorialEscalation_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "TerritorialEscalation_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "TerritorialEscalation_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "TerritorialEscalation_escalatedById_fkey" FOREIGN KEY ("escalatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

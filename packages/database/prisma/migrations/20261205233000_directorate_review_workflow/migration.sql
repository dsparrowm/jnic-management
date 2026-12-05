-- Directorate report production review workflow.

ALTER TYPE "TemplateReportStatus" ADD VALUE IF NOT EXISTS 'RETURNED';

CREATE TYPE "TemplateReportAction" AS ENUM ('REVIEWED', 'RETURNED', 'RESUBMITTED');

CREATE TABLE "TemplateReportReview" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" "TemplateReportAction" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TemplateReportReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TemplateReportReview_reportId_createdAt_idx" ON "TemplateReportReview"("reportId", "createdAt");
CREATE INDEX "TemplateReportReview_actorId_idx" ON "TemplateReportReview"("actorId");

ALTER TABLE "TemplateReportReview" ADD CONSTRAINT "TemplateReportReview_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "TemplateReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TemplateReportReview" ADD CONSTRAINT "TemplateReportReview_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

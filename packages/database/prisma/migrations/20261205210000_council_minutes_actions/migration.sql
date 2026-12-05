-- Quarterly Executive Council minutes, decisions and follow-up actions.
CREATE TYPE "CouncilActionKind" AS ENUM ('DECISION', 'RESOLUTION', 'FOLLOW_UP');
CREATE TYPE "CouncilActionStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED');

CREATE TABLE "CouncilMeeting" (
  "id" TEXT NOT NULL,
  "quarter" INTEGER NOT NULL,
  "year" INTEGER NOT NULL,
  "minutes" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CouncilMeeting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CouncilAction" (
  "id" TEXT NOT NULL,
  "meetingId" TEXT NOT NULL,
  "kind" "CouncilActionKind" NOT NULL,
  "title" TEXT NOT NULL,
  "details" TEXT,
  "ownerId" TEXT NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "status" "CouncilActionStatus" NOT NULL DEFAULT 'OPEN',
  "completionNote" TEXT,
  "completedById" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CouncilAction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CouncilMeeting_quarter_year_key" ON "CouncilMeeting"("quarter", "year");
CREATE INDEX "CouncilAction_meetingId_status_idx" ON "CouncilAction"("meetingId", "status");
CREATE INDEX "CouncilAction_ownerId_status_idx" ON "CouncilAction"("ownerId", "status");

ALTER TABLE "CouncilMeeting"
  ADD CONSTRAINT "CouncilMeeting_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CouncilAction"
  ADD CONSTRAINT "CouncilAction_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CouncilMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CouncilAction_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CouncilAction_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CouncilAction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

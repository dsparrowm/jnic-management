-- Complete B4 consolidated-report fields from the territorial management document.
ALTER TABLE "MonthlySummary"
  ADD COLUMN "newMembers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "outreachNote" TEXT,
  ADD COLUMN "pastorTransfers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pastorVacancies" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "personnelNote" TEXT,
  ADD COLUMN "welfareCasesOpen" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "welfareCasesResolved" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "challengesNote" TEXT,
  ADD COLUMN "supportRequestNote" TEXT,
  ADD COLUMN "sensitiveNote" TEXT;

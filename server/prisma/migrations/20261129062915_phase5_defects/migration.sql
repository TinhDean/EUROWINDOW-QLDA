-- CreateEnum
CREATE TYPE "DefectStatus" AS ENUM ('NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK', 'FIXED', 'CLOSED', 'VOIDED');

-- CreateEnum
CREATE TYPE "DefectSource" AS ENUM ('INTERNAL', 'SUPERVISOR', 'INVESTOR', 'SUSPECT_LOT');

-- CreateTable
CREATE TABLE "Defect" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "inspectionId" TEXT,
    "roundId" TEXT,
    "templateItemId" TEXT,
    "source" "DefectSource" NOT NULL DEFAULT 'INTERNAL',
    "typeId" TEXT,
    "severityId" TEXT NOT NULL,
    "locationNote" TEXT,
    "description" TEXT NOT NULL,
    "measuredValue" DOUBLE PRECISION,
    "cause" TEXT,
    "responsibleOrgId" TEXT,
    "responsibleText" TEXT,
    "assigneeId" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TIMESTAMP(3),
    "fixMeasure" TEXT,
    "fixReportedAt" TIMESTAMP(3),
    "fixReportedById" TEXT,
    "fixCount" INTEGER NOT NULL DEFAULT 0,
    "lastRecheckAt" TIMESTAMP(3),
    "lastRecheckById" TEXT,
    "lastRecheckResult" TEXT,
    "blocksSubmission" BOOLEAN NOT NULL DEFAULT false,
    "pinX" DOUBLE PRECISION,
    "pinY" DOUBLE PRECISION,
    "status" "DefectStatus" NOT NULL DEFAULT 'NEW',
    "statusAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "overdueNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "Defect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefectRecheck" (
    "id" TEXT NOT NULL,
    "defectId" TEXT NOT NULL,
    "no" INTEGER NOT NULL,
    "result" TEXT NOT NULL,
    "note" TEXT,
    "checkedById" TEXT,
    "checkedByName" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DefectRecheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Defect_projectId_status_idx" ON "Defect"("projectId", "status");

-- CreateIndex
CREATE INDEX "Defect_positionId_idx" ON "Defect"("positionId");

-- CreateIndex
CREATE INDEX "Defect_roundId_idx" ON "Defect"("roundId");

-- CreateIndex
CREATE INDEX "Defect_projectId_dueDate_idx" ON "Defect"("projectId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Defect_projectId_code_key" ON "Defect"("projectId", "code");

-- CreateIndex
CREATE INDEX "DefectRecheck_defectId_idx" ON "DefectRecheck"("defectId");

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "ProductPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "InspectionRound"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_severityId_fkey" FOREIGN KEY ("severityId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_responsibleOrgId_fkey" FOREIGN KEY ("responsibleOrgId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectRecheck" ADD CONSTRAINT "DefectRecheck_defectId_fkey" FOREIGN KEY ("defectId") REFERENCES "Defect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

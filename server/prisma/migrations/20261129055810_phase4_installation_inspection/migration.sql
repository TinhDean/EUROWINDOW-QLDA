-- CreateEnum
CREATE TYPE "InstallationStage" AS ENUM ('SITE_CHECK', 'FRAME', 'FINISH', 'INTERNAL', 'SUPERVISOR');

-- CreateEnum
CREATE TYPE "ChecklistResultType" AS ENUM ('PASS_FAIL', 'MEASURE', 'BOTH');

-- CreateEnum
CREATE TYPE "RoundResult" AS ENUM ('PENDING', 'PASS', 'FAIL');

-- CreateEnum
CREATE TYPE "RoundKind" AS ENUM ('CHECK', 'SUPERVISOR');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "fieldTestWorkItems" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "workItemId" TEXT NOT NULL,
    "stage" "InstallationStage" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistTemplateItem" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "resultType" "ChecklistResultType" NOT NULL DEFAULT 'PASS_FAIL',
    "unit" TEXT,
    "requiredValue" DOUBLE PRECISION,
    "toleranceMinus" DOUBLE PRECISION,
    "tolerancePlus" DOUBLE PRECISION,
    "valueNote" TEXT,
    "sourceVersionId" TEXT NOT NULL,
    "sourceClause" TEXT NOT NULL,
    "photoRequired" BOOLEAN NOT NULL DEFAULT false,
    "mustPass" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ChecklistTemplateItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstallationInspection" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "minutesNo" TEXT,
    "stage" "InstallationStage" NOT NULL,
    "workItemId" TEXT NOT NULL,
    "workTypeId" TEXT,
    "templateId" TEXT,
    "teamId" TEXT,
    "inspectorId" TEXT,
    "constructionDate" TIMESTAMP(3),
    "inspectionDate" TIMESTAMP(3) NOT NULL,
    "drawingVersionId" TEXT,
    "methodVersionId" TEXT,
    "note" TEXT,
    "signStatus" "MinutesSignStatus" NOT NULL DEFAULT 'NOT_CREATED',
    "minutesCreatedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "InstallationInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionRound" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "roundNo" INTEGER NOT NULL,
    "kind" "RoundKind" NOT NULL DEFAULT 'CHECK',
    "prevRoundId" TEXT,
    "inspectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inspectorId" TEXT,
    "result" "RoundResult" NOT NULL DEFAULT 'PENDING',
    "concludedById" TEXT,
    "concludedByName" TEXT,
    "concludedAt" TIMESTAMP(3),
    "note" TEXT,
    "fixNote" TEXT,
    "fixReportedAt" TIMESTAMP(3),
    "fixReportedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionItem" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "templateItemId" TEXT NOT NULL,
    "measuredValue" DOUBLE PRECISION,
    "passed" BOOLEAN,
    "note" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChecklistTemplate_projectId_stage_idx" ON "ChecklistTemplate"("projectId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistTemplate_projectId_workItemId_stage_version_key" ON "ChecklistTemplate"("projectId", "workItemId", "stage", "version");

-- CreateIndex
CREATE INDEX "ChecklistTemplateItem_templateId_idx" ON "ChecklistTemplateItem"("templateId");

-- CreateIndex
CREATE INDEX "InstallationInspection_projectId_stage_idx" ON "InstallationInspection"("projectId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "InstallationInspection_projectId_code_key" ON "InstallationInspection"("projectId", "code");

-- CreateIndex
CREATE INDEX "InspectionRound_positionId_idx" ON "InspectionRound"("positionId");

-- CreateIndex
CREATE INDEX "InspectionRound_projectId_result_idx" ON "InspectionRound"("projectId", "result");

-- CreateIndex
CREATE UNIQUE INDEX "InspectionRound_inspectionId_positionId_roundNo_key" ON "InspectionRound"("inspectionId", "positionId", "roundNo");

-- CreateIndex
CREATE UNIQUE INDEX "InspectionItem_roundId_templateItemId_key" ON "InspectionItem"("roundId", "templateItemId");

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplateItem" ADD CONSTRAINT "ChecklistTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationInspection" ADD CONSTRAINT "InstallationInspection_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionRound" ADD CONSTRAINT "InspectionRound_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "InstallationInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionRound" ADD CONSTRAINT "InspectionRound_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "ProductPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionItem" ADD CONSTRAINT "InspectionItem_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "InspectionRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionItem" ADD CONSTRAINT "InspectionItem_templateItemId_fkey" FOREIGN KEY ("templateItemId") REFERENCES "ChecklistTemplateItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

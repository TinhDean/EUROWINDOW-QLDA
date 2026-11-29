-- CreateEnum
CREATE TYPE "MaterialInspectionStatus" AS ENUM ('NOT_INSPECTED', 'INSPECTING', 'PASSED', 'FAILED', 'PARTIAL', 'AWAITING_DOCS', 'PENDING_ACTION');

-- CreateEnum
CREATE TYPE "MinutesSignStatus" AS ENUM ('NOT_CREATED', 'CREATED_UNSIGNED', 'PARTIALLY_SIGNED', 'SIGNED_ALL');

-- CreateEnum
CREATE TYPE "SupervisorApprovalStatus" AS ENUM ('NOT_SUBMITTED', 'SUBMITTED', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MaterialLineResult" AS ENUM ('NOT_INSPECTED', 'PASSED', 'FAILED', 'AWAITING_DOCS', 'PENDING_ACTION');

-- CreateEnum
CREATE TYPE "DispositionType" AS ENUM ('RETURN', 'EXCHANGE', 'QUARANTINE', 'CONDITIONAL');

-- CreateEnum
CREATE TYPE "DispositionStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'VOIDED');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "lotRequiresSupervisor" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requiredSignRoles" JSONB;

-- CreateTable
CREATE TABLE "MaterialInspection" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "minutesNo" TEXT,
    "inspectionDate" TIMESTAMP(3) NOT NULL,
    "blockId" TEXT,
    "supplierId" TEXT,
    "deliveryNoteNo" TEXT,
    "inspectorId" TEXT,
    "supplierRep" TEXT,
    "supervisorRep" TEXT,
    "note" TEXT,
    "inspectionStatus" "MaterialInspectionStatus" NOT NULL DEFAULT 'NOT_INSPECTED',
    "concludedAt" TIMESTAMP(3),
    "concludedById" TEXT,
    "conclusionNote" TEXT,
    "signStatus" "MinutesSignStatus" NOT NULL DEFAULT 'NOT_CREATED',
    "minutesCreatedAt" TIMESTAMP(3),
    "approvalStatus" "SupervisorApprovalStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "submittedAt" TIMESTAMP(3),
    "supervisorResultAt" TIMESTAMP(3),
    "supervisorResultBy" TEXT,
    "supervisorNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "MaterialInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialInspectionLine" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "materialTypeId" TEXT,
    "materialName" TEXT NOT NULL,
    "materialCode" TEXT,
    "specification" TEXT,
    "unitId" TEXT,
    "deliveredQty" DOUBLE PRECISION NOT NULL,
    "passedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "failedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lotNo" TEXT,
    "result" "MaterialLineResult" NOT NULL DEFAULT 'NOT_INSPECTED',
    "resultNote" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "MaterialInspectionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Disposition" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "type" "DispositionType" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "status" "DispositionStatus" NOT NULL DEFAULT 'PROPOSED',
    "returnDate" TIMESTAMP(3),
    "returnDocNo" TEXT,
    "replacementInspectionId" TEXT,
    "quarantineLocation" TEXT,
    "reason" TEXT,
    "deadline" TIMESTAMP(3),
    "conditions" TEXT,
    "usageScope" TEXT,
    "note" TEXT,
    "proposedById" TEXT,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" TEXT,
    "confirmedByName" TEXT,
    "confirmedRole" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "attachmentId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "Disposition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialInspection_projectId_inspectionStatus_idx" ON "MaterialInspection"("projectId", "inspectionStatus");

-- CreateIndex
CREATE INDEX "MaterialInspection_projectId_inspectionDate_idx" ON "MaterialInspection"("projectId", "inspectionDate");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialInspection_projectId_code_key" ON "MaterialInspection"("projectId", "code");

-- CreateIndex
CREATE INDEX "MaterialInspectionLine_inspectionId_idx" ON "MaterialInspectionLine"("inspectionId");

-- CreateIndex
CREATE INDEX "MaterialInspectionLine_projectId_lotNo_idx" ON "MaterialInspectionLine"("projectId", "lotNo");

-- CreateIndex
CREATE INDEX "MaterialInspectionLine_projectId_materialCode_idx" ON "MaterialInspectionLine"("projectId", "materialCode");

-- CreateIndex
CREATE INDEX "Disposition_lineId_idx" ON "Disposition"("lineId");

-- CreateIndex
CREATE INDEX "Disposition_projectId_type_status_idx" ON "Disposition"("projectId", "type", "status");

-- AddForeignKey
ALTER TABLE "MaterialInspection" ADD CONSTRAINT "MaterialInspection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspection" ADD CONSTRAINT "MaterialInspection_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "Block"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspection" ADD CONSTRAINT "MaterialInspection_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspection" ADD CONSTRAINT "MaterialInspection_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspectionLine" ADD CONSTRAINT "MaterialInspectionLine_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "MaterialInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspectionLine" ADD CONSTRAINT "MaterialInspectionLine_materialTypeId_fkey" FOREIGN KEY ("materialTypeId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialInspectionLine" ADD CONSTRAINT "MaterialInspectionLine_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disposition" ADD CONSTRAINT "Disposition_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "MaterialInspectionLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

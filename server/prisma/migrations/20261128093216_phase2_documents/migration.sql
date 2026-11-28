-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UNSIGNED', 'SIGNED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'VOIDED');

-- CreateEnum
CREATE TYPE "ApprovalGroup" AS ENUM ('APPROVED', 'APPROVED_WITH_COMMENTS', 'REJECTED');

-- CreateTable
CREATE TABLE "ApprovalCode" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "group" "ApprovalGroup" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "ApprovalCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "workItemId" TEXT,
    "blockIds" TEXT[],
    "ownerId" TEXT,
    "note" TEXT,
    "currentVersionId" TEXT,
    "latestVersionId" TEXT,
    "latestRevision" TEXT,
    "latestStatus" "DocumentStatus",
    "latestStatusAt" TIMESTAMP(3),
    "latestGroup" "ApprovalGroup",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentScope" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "productTypeId" TEXT,
    "materialTypeId" TEXT,
    "materialCode" TEXT,
    "supplierId" TEXT,

    CONSTRAINT "DocumentScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "revisionIndex" INTEGER NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UNSIGNED',
    "statusAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "preparedById" TEXT,
    "responsibleName" TEXT,
    "statusNote" TEXT,
    "signedAt" TIMESTAMP(3),
    "signerName" TEXT,
    "signerRole" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedTo" TEXT,
    "submittedByName" TEXT,
    "submittedVersion" TEXT,
    "transmittalNo" TEXT,
    "responseStatus" TEXT,
    "approvalCodeId" TEXT,
    "approvalGroup" "ApprovalGroup",
    "approvedAt" TIMESTAMP(3),
    "approverName" TEXT,
    "approvalComments" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectedByName" TEXT,
    "rejectionNote" TEXT,
    "supersededById" TEXT,
    "supersededAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedById" TEXT,
    "statusBeforeVoid" "DocumentStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentReference" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "entityLabel" TEXT,
    "documentVersionId" TEXT NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "DocumentReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Signature" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "signerName" TEXT NOT NULL,
    "signerUserId" TEXT,
    "organization" TEXT,
    "signRole" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'WET_SCAN',
    "attachmentId" TEXT,
    "recordedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "Signature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "type" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "message" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalCode_projectId_code_key" ON "ApprovalCode"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Document_currentVersionId_key" ON "Document"("currentVersionId");

-- CreateIndex
CREATE INDEX "Document_projectId_latestStatus_idx" ON "Document"("projectId", "latestStatus");

-- CreateIndex
CREATE INDEX "Document_projectId_typeId_idx" ON "Document"("projectId", "typeId");

-- CreateIndex
CREATE UNIQUE INDEX "Document_projectId_code_key" ON "Document"("projectId", "code");

-- CreateIndex
CREATE INDEX "DocumentScope_documentId_idx" ON "DocumentScope"("documentId");

-- CreateIndex
CREATE INDEX "DocumentScope_productTypeId_idx" ON "DocumentScope"("productTypeId");

-- CreateIndex
CREATE INDEX "DocumentVersion_projectId_status_idx" ON "DocumentVersion"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_documentId_revision_key" ON "DocumentVersion"("documentId", "revision");

-- CreateIndex
CREATE INDEX "DocumentReference_documentVersionId_idx" ON "DocumentReference"("documentVersionId");

-- CreateIndex
CREATE INDEX "DocumentReference_entityType_entityId_idx" ON "DocumentReference"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "Signature_entityType_entityId_idx" ON "Signature"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- AddForeignKey
ALTER TABLE "ApprovalCode" ADD CONSTRAINT "ApprovalCode_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentScope" ADD CONSTRAINT "DocumentScope_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentScope" ADD CONSTRAINT "DocumentScope_productTypeId_fkey" FOREIGN KEY ("productTypeId") REFERENCES "ProductType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentScope" ADD CONSTRAINT "DocumentScope_materialTypeId_fkey" FOREIGN KEY ("materialTypeId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentScope" ADD CONSTRAINT "DocumentScope_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_approvalCodeId_fkey" FOREIGN KEY ("approvalCodeId") REFERENCES "ApprovalCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Signature" ADD CONSTRAINT "Signature_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

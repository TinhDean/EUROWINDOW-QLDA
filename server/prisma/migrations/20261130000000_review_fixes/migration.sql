-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "currentGroup" "ApprovalGroup",
ADD COLUMN     "currentRevision" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_documentId_revisionIndex_key" ON "DocumentVersion"("documentId", "revisionIndex");


-- CreateTable
CREATE TABLE "SavedFilter" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedFilter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedFilter_userId_projectId_page_idx" ON "SavedFilter"("userId", "projectId", "page");

-- CreateIndex
CREATE UNIQUE INDEX "SavedFilter_userId_projectId_page_name_key" ON "SavedFilter"("userId", "projectId", "page", "name");

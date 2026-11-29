-- CreateEnum
CREATE TYPE "TrackedChangeKind" AS ENUM ('insert', 'delete');

-- CreateEnum
CREATE TYPE "TrackedChangeStatus" AS ENUM ('pending', 'accepted', 'rejected');

-- CreateTable
CREATE TABLE "tracked_changes" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "kind" "TrackedChangeKind" NOT NULL,
    "anchorFrom" TEXT NOT NULL,
    "anchorTo" TEXT NOT NULL,
    "status" "TrackedChangeStatus" NOT NULL DEFAULT 'pending',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tracked_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tracked_changes_fileId_idx" ON "tracked_changes"("fileId");

-- CreateIndex
CREATE INDEX "tracked_changes_projectId_idx" ON "tracked_changes"("projectId");

-- AddForeignKey
ALTER TABLE "tracked_changes" ADD CONSTRAINT "tracked_changes_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracked_changes" ADD CONSTRAINT "tracked_changes_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "project_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracked_changes" ADD CONSTRAINT "tracked_changes_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracked_changes" ADD CONSTRAINT "tracked_changes_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

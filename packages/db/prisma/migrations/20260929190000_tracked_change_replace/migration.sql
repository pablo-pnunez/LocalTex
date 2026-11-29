-- AlterEnum
ALTER TYPE "TrackedChangeKind" ADD VALUE 'replace';

-- AlterTable
ALTER TABLE "tracked_changes" ADD COLUMN "anchorSplit" TEXT;

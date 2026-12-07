-- CreateEnum
CREATE TYPE "EvidenceSource" AS ENUM ('APP', 'ZALO');

-- CreateEnum
CREATE TYPE "EvidenceReview" AS ENUM ('PASSED', 'NEEDS_FIX', 'FAILED');

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "fixEvidenceId" TEXT,
ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "pinNo" INTEGER,
ADD COLUMN     "pinX" DOUBLE PRECISION,
ADD COLUMN     "pinY" DOUBLE PRECISION,
ADD COLUMN     "resolvedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Defect" ADD COLUMN     "commentId" TEXT,
ADD COLUMN     "evidenceId" TEXT;

-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN     "locationTag" TEXT,
ADD COLUMN     "review" "EvidenceReview",
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "source" "EvidenceSource" NOT NULL DEFAULT 'APP';

-- CreateIndex
CREATE UNIQUE INDEX "Defect_commentId_key" ON "Defect"("commentId");

-- CreateIndex
CREATE INDEX "Evidence_stepId_createdAt_idx" ON "Evidence"("stepId", "createdAt");

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_fixEvidenceId_fkey" FOREIGN KEY ("fixEvidenceId") REFERENCES "Evidence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


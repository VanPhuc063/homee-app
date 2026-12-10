-- AlterTable
ALTER TABLE "MaterialLogPhoto" ADD COLUMN     "accuracy" DOUBLE PRECISION,
ADD COLUMN     "durationSec" INTEGER,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'INVOICE',
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "takenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ReportDay" ADD COLUMN     "materialAnswer" TEXT,
ADD COLUMN     "materialAnsweredAt" TIMESTAMP(3),
ADD COLUMN     "materialAnsweredById" TEXT;


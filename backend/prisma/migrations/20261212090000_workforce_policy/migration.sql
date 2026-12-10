-- AlterTable
ALTER TABLE "ReportDay" ADD COLUMN     "laborLateNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "laborShortNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TeamWorker" ADD COLUMN     "consentAt" TIMESTAMP(3),
ADD COLUMN     "idHash" TEXT,
ADD COLUMN     "idLast4" TEXT,
ADD COLUMN     "idNumberEnc" TEXT,
ADD COLUMN     "idPhotoKey" TEXT,
ADD COLUMN     "trades" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "workerRole" TEXT NOT NULL DEFAULT 'MAIN';

-- AlterTable
ALTER TABLE "WorkforceReport" ADD COLUMN     "minRequired" INTEGER;

-- AlterTable
ALTER TABLE "WorkforceReportPhoto" ADD COLUMN     "accuracy" DOUBLE PRECISION,
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "takenAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "WorkforcePolicy" (
    "projectId" TEXT NOT NULL,
    "minWorkers" INTEGER NOT NULL DEFAULT 0,
    "phaseMins" JSONB,
    "workDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "deadline" TEXT NOT NULL DEFAULT '09:00',
    "notifyShort" BOOLEAN NOT NULL DEFAULT true,
    "notifyLate" BOOLEAN NOT NULL DEFAULT true,
    "dailySummary" BOOLEAN NOT NULL DEFAULT true,
    "pinHash" TEXT,
    "lockedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkforcePolicy_pkey" PRIMARY KEY ("projectId")
);

-- AddForeignKey
ALTER TABLE "WorkforcePolicy" ADD CONSTRAINT "WorkforcePolicy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


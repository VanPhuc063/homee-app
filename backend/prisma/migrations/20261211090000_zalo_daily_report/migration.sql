-- CreateEnum
CREATE TYPE "ReportChannel" AS ENUM ('APP', 'ZALO');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "driveBotDetail" TEXT,
ADD COLUMN     "driveBotStatus" TEXT,
ADD COLUMN     "driveBotStatusAt" TIMESTAMP(3),
ADD COLUMN     "driveTokenError" TEXT,
ADD COLUMN     "driveTokenSyncedAt" TIMESTAMP(3),
ADD COLUMN     "reportChannel" "ReportChannel" NOT NULL DEFAULT 'APP',
ADD COLUMN     "reportCode" TEXT,
ADD COLUMN     "zaloGroupName" TEXT,
ADD COLUMN     "zaloLinkedAt" TIMESTAMP(3),
ADD COLUMN     "zaloPendingLink" JSONB;

-- CreateTable
CREATE TABLE "ZaloSender" (
    "projectId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "userId" TEXT,
    "lastSeen" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZaloSender_pkey" PRIMARY KEY ("projectId","uid")
);

-- CreateTable
CREATE TABLE "ZaloDayPlan" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZaloDayPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ZaloReportItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "senderUid" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "messageIds" TEXT[],
    "command" TEXT,
    "kind" TEXT NOT NULL,
    "taskNo" INTEGER,
    "stepId" TEXT,
    "markDone" BOOLEAN NOT NULL DEFAULT false,
    "newStepName" TEXT,
    "note" TEXT,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZaloReportItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportDay" (
    "projectId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "offStatus" TEXT,
    "offReason" TEXT,
    "offRequestedById" TEXT,
    "offDecidedById" TEXT,
    "offDecidedAt" TIMESTAMP(3),
    "missedNotifiedAt" TIMESTAMP(3),

    CONSTRAINT "ReportDay_pkey" PRIMARY KEY ("projectId","date")
);

-- CreateIndex
CREATE UNIQUE INDEX "ZaloDayPlan_projectId_date_key" ON "ZaloDayPlan"("projectId", "date");

-- CreateIndex
CREATE INDEX "ZaloReportItem_projectId_date_idx" ON "ZaloReportItem"("projectId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Project_reportCode_key" ON "Project"("reportCode");

-- AddForeignKey
ALTER TABLE "ZaloSender" ADD CONSTRAINT "ZaloSender_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZaloDayPlan" ADD CONSTRAINT "ZaloDayPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZaloReportItem" ADD CONSTRAINT "ZaloReportItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDay" ADD CONSTRAINT "ReportDay_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


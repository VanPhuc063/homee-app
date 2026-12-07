-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "zaloProjectId" TEXT;

-- CreateTable
CREATE TABLE "ZaloMessage" (
    "id" TEXT NOT NULL,
    "msgId" TEXT NOT NULL,
    "zaloProjectId" TEXT NOT NULL,
    "zaloProjectName" TEXT NOT NULL,
    "projectId" TEXT,
    "groupId" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "senderUid" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "senderIsSelf" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "quote" JSONB,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "recalled" BOOLEAN NOT NULL DEFAULT false,
    "recalledAt" TIMESTAMP(3),
    "files" JSONB NOT NULL DEFAULT '[]',
    "eventAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZaloMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ZaloMessage_projectId_sentAt_idx" ON "ZaloMessage"("projectId", "sentAt");

-- CreateIndex
CREATE INDEX "ZaloMessage_zaloProjectId_idx" ON "ZaloMessage"("zaloProjectId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_zaloProjectId_key" ON "Project"("zaloProjectId");

-- AddForeignKey
ALTER TABLE "ZaloMessage" ADD CONSTRAINT "ZaloMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;


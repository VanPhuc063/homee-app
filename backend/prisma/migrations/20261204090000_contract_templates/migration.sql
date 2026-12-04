-- AlterEnum
ALTER TYPE "ContractType" ADD VALUE 'HOAN_THIEN';

-- AlterTable
ALTER TABLE "ProcessTemplate" ADD COLUMN     "contractType" "ContractType";

-- CreateIndex
CREATE UNIQUE INDEX "ProcessTemplate_contractType_key" ON "ProcessTemplate"("contractType");


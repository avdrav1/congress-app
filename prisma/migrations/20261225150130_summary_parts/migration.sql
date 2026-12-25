-- AlterTable
ALTER TABLE "BillSummary" ADD COLUMN     "parts" INTEGER NOT NULL DEFAULT 1;

-- The four summaries written in parts before this column existed.
UPDATE "BillSummary" SET "parts" = 3 WHERE "billId" IN ('119-s-1071', '119-s-2296', '119-hr-11244');
UPDATE "BillSummary" SET "parts" = 2 WHERE "billId" = '119-hr-8800';

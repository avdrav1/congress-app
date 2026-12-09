-- CreateTable
CREATE TABLE "StateBillSummary" (
    "billId" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "points" TEXT[],
    "model" TEXT NOT NULL,
    "textUrl" TEXT,
    "textChars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StateBillSummary_pkey" PRIMARY KEY ("billId")
);

-- AddForeignKey
ALTER TABLE "StateBillSummary" ADD CONSTRAINT "StateBillSummary_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

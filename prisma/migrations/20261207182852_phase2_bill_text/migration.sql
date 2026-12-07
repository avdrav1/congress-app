-- CreateTable
CREATE TABLE "BillText" (
    "url" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "versionType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillText_pkey" PRIMARY KEY ("url")
);

-- CreateIndex
CREATE INDEX "BillText_billId_idx" ON "BillText"("billId");

-- AddForeignKey
ALTER TABLE "BillText" ADD CONSTRAINT "BillText_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

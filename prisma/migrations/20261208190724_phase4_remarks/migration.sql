-- CreateTable
CREATE TABLE "Remark" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "section" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "citation" TEXT,
    "url" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "words" INTEGER NOT NULL,

    CONSTRAINT "Remark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemarkBill" (
    "remarkId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,

    CONSTRAINT "RemarkBill_pkey" PRIMARY KEY ("remarkId","billId")
);

-- CreateIndex
CREATE INDEX "Remark_memberId_date_idx" ON "Remark"("memberId", "date");

-- CreateIndex
CREATE INDEX "Remark_date_idx" ON "Remark"("date");

-- CreateIndex
CREATE INDEX "RemarkBill_billId_idx" ON "RemarkBill"("billId");

-- AddForeignKey
ALTER TABLE "Remark" ADD CONSTRAINT "Remark_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemarkBill" ADD CONSTRAINT "RemarkBill_remarkId_fkey" FOREIGN KEY ("remarkId") REFERENCES "Remark"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemarkBill" ADD CONSTRAINT "RemarkBill_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

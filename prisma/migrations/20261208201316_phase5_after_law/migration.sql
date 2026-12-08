-- CreateTable
CREATE TABLE "Regulation" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "abstract" TEXT,
    "agencies" TEXT[],
    "publishedAt" DATE NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "Regulation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulationLaw" (
    "regulationId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,

    CONSTRAINT "RegulationLaw_pkey" PRIMARY KEY ("regulationId","billId")
);

-- CreateTable
CREATE TABLE "LawSpending" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "state" TEXT,
    "district" INTEGER,
    "obligated" BIGINT NOT NULL,
    "outlays" BIGINT NOT NULL,

    CONSTRAINT "LawSpending_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawSpendingRead" (
    "billId" TEXT NOT NULL,
    "codes" TEXT[],
    "readAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LawSpendingRead_pkey" PRIMARY KEY ("billId")
);

-- CreateIndex
CREATE INDEX "Regulation_publishedAt_idx" ON "Regulation"("publishedAt");

-- CreateIndex
CREATE INDEX "RegulationLaw_billId_idx" ON "RegulationLaw"("billId");

-- CreateIndex
CREATE INDEX "LawSpending_billId_idx" ON "LawSpending"("billId");

-- CreateIndex
CREATE INDEX "LawSpending_state_district_idx" ON "LawSpending"("state", "district");

-- AddForeignKey
ALTER TABLE "RegulationLaw" ADD CONSTRAINT "RegulationLaw_regulationId_fkey" FOREIGN KEY ("regulationId") REFERENCES "Regulation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulationLaw" ADD CONSTRAINT "RegulationLaw_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawSpending" ADD CONSTRAINT "LawSpending_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawSpendingRead" ADD CONSTRAINT "LawSpendingRead_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

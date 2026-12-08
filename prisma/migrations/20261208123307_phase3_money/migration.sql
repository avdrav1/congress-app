-- CreateTable
CREATE TABLE "FecCommittee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT,
    "designation" TEXT,
    "orgType" TEXT,
    "connectedOrg" TEXT,

    CONSTRAINT "FecCommittee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contribution" (
    "id" BIGINT NOT NULL,
    "memberId" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "inKind" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Contribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignTotals" (
    "memberId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "receipts" INTEGER NOT NULL,
    "fromIndividuals" INTEGER NOT NULL,
    "fromCommittees" INTEGER NOT NULL,
    "fromParty" INTEGER NOT NULL,
    "fromCandidate" INTEGER NOT NULL,
    "coverageEnd" DATE,
    "candidateId" TEXT NOT NULL,

    CONSTRAINT "CampaignTotals_pkey" PRIMARY KEY ("memberId","cycle")
);

-- CreateTable
CREATE TABLE "TradeReport" (
    "docId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "filedDate" DATE NOT NULL,
    "electronic" BOOLEAN NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "TradeReport_pkey" PRIMARY KEY ("docId")
);

-- CreateTable
CREATE TABLE "StockTrade" (
    "id" SERIAL NOT NULL,
    "docId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "memberId" TEXT NOT NULL,
    "owner" TEXT,
    "asset" TEXT NOT NULL,
    "ticker" TEXT,
    "assetType" TEXT,
    "kind" TEXT NOT NULL,
    "partial" BOOLEAN NOT NULL DEFAULT false,
    "tradeDate" DATE NOT NULL,
    "notifiedDate" DATE,
    "amountLow" INTEGER NOT NULL,
    "amountHigh" INTEGER,

    CONSTRAINT "StockTrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LobbyingFiling" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "client" TEXT NOT NULL,
    "registrant" TEXT NOT NULL,
    "amount" INTEGER,
    "postedAt" TIMESTAMP(3) NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "LobbyingFiling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LobbyingBill" (
    "filingId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,

    CONSTRAINT "LobbyingBill_pkey" PRIMARY KEY ("filingId","billId")
);

-- CreateIndex
CREATE INDEX "Contribution_memberId_cycle_date_idx" ON "Contribution"("memberId", "cycle", "date");

-- CreateIndex
CREATE INDEX "Contribution_committeeId_idx" ON "Contribution"("committeeId");

-- CreateIndex
CREATE INDEX "TradeReport_memberId_idx" ON "TradeReport"("memberId");

-- CreateIndex
CREATE INDEX "StockTrade_memberId_tradeDate_idx" ON "StockTrade"("memberId", "tradeDate");

-- CreateIndex
CREATE UNIQUE INDEX "StockTrade_docId_seq_key" ON "StockTrade"("docId", "seq");

-- CreateIndex
CREATE INDEX "LobbyingFiling_year_quarter_idx" ON "LobbyingFiling"("year", "quarter");

-- CreateIndex
CREATE INDEX "LobbyingBill_billId_idx" ON "LobbyingBill"("billId");

-- AddForeignKey
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "FecCommittee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignTotals" ADD CONSTRAINT "CampaignTotals_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeReport" ADD CONSTRAINT "TradeReport_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTrade" ADD CONSTRAINT "StockTrade_docId_fkey" FOREIGN KEY ("docId") REFERENCES "TradeReport"("docId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTrade" ADD CONSTRAINT "StockTrade_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyingBill" ADD CONSTRAINT "LobbyingBill_filingId_fkey" FOREIGN KEY ("filingId") REFERENCES "LobbyingFiling"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyingBill" ADD CONSTRAINT "LobbyingBill_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "StateLegislature" (
    "state" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "upperName" TEXT,
    "lowerName" TEXT,
    "url" TEXT,
    "jurisdictionId" TEXT NOT NULL,
    "loadedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StateLegislature_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "StateSession" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "special" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE,
    "endDate" DATE,
    "active" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StateSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateLegislator" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "givenName" TEXT,
    "familyName" TEXT,
    "party" TEXT,
    "chamber" TEXT,
    "district" TEXT,
    "title" TEXT,
    "inOffice" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "imageUrl" TEXT,

    CONSTRAINT "StateLegislator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateBill" (
    "id" TEXT NOT NULL,
    "ocdId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "chamber" TEXT,
    "subjects" TEXT[],
    "introducedDate" DATE,
    "latestActionDate" DATE,
    "latestActionText" TEXT,
    "passedLowerDate" DATE,
    "passedUpperDate" DATE,
    "signedDate" DATE,
    "vetoedDate" DATE,
    "becameLawDate" DATE,
    "sourceUrl" TEXT,

    CONSTRAINT "StateBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateBillAction" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "kinds" TEXT[],
    "chamber" TEXT,

    CONSTRAINT "StateBillAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateBillSponsor" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legislatorId" TEXT,
    "primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StateBillSponsor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateBillText" (
    "billId" TEXT NOT NULL,
    "url" TEXT,
    "text" TEXT NOT NULL,

    CONSTRAINT "StateBillText_pkey" PRIMARY KEY ("billId")
);

-- CreateTable
CREATE TABLE "StateVote" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "billId" TEXT,
    "chamber" TEXT,
    "votedAt" DATE NOT NULL,
    "motion" TEXT NOT NULL,
    "kinds" TEXT[],
    "passed" BOOLEAN NOT NULL,
    "yes" INTEGER NOT NULL,
    "no" INTEGER NOT NULL,
    "other" INTEGER NOT NULL,

    CONSTRAINT "StateVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateVotePosition" (
    "id" SERIAL NOT NULL,
    "voteId" TEXT NOT NULL,
    "legislatorId" TEXT,
    "voterName" TEXT NOT NULL,
    "cast" TEXT NOT NULL,

    CONSTRAINT "StateVotePosition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StateLegislature_jurisdictionId_key" ON "StateLegislature"("jurisdictionId");

-- CreateIndex
CREATE INDEX "StateSession_state_startDate_idx" ON "StateSession"("state", "startDate");

-- CreateIndex
CREATE INDEX "StateLegislator_state_chamber_district_inOffice_idx" ON "StateLegislator"("state", "chamber", "district", "inOffice");

-- CreateIndex
CREATE UNIQUE INDEX "StateBill_ocdId_key" ON "StateBill"("ocdId");

-- CreateIndex
CREATE INDEX "StateBill_state_latestActionDate_idx" ON "StateBill"("state", "latestActionDate");

-- CreateIndex
CREATE INDEX "StateBill_sessionId_kind_idx" ON "StateBill"("sessionId", "kind");

-- CreateIndex
CREATE INDEX "StateBillAction_billId_seq_idx" ON "StateBillAction"("billId", "seq");

-- CreateIndex
CREATE INDEX "StateBillSponsor_billId_idx" ON "StateBillSponsor"("billId");

-- CreateIndex
CREATE INDEX "StateBillSponsor_legislatorId_idx" ON "StateBillSponsor"("legislatorId");

-- CreateIndex
CREATE INDEX "StateVote_billId_idx" ON "StateVote"("billId");

-- CreateIndex
CREATE INDEX "StateVote_state_votedAt_idx" ON "StateVote"("state", "votedAt");

-- CreateIndex
CREATE INDEX "StateVotePosition_voteId_idx" ON "StateVotePosition"("voteId");

-- CreateIndex
CREATE INDEX "StateVotePosition_legislatorId_idx" ON "StateVotePosition"("legislatorId");

-- AddForeignKey
ALTER TABLE "StateSession" ADD CONSTRAINT "StateSession_state_fkey" FOREIGN KEY ("state") REFERENCES "StateLegislature"("state") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateLegislator" ADD CONSTRAINT "StateLegislator_state_fkey" FOREIGN KEY ("state") REFERENCES "StateLegislature"("state") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateBill" ADD CONSTRAINT "StateBill_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StateSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateBillAction" ADD CONSTRAINT "StateBillAction_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateBillSponsor" ADD CONSTRAINT "StateBillSponsor_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateBillSponsor" ADD CONSTRAINT "StateBillSponsor_legislatorId_fkey" FOREIGN KEY ("legislatorId") REFERENCES "StateLegislator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateBillText" ADD CONSTRAINT "StateBillText_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateVote" ADD CONSTRAINT "StateVote_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StateSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateVote" ADD CONSTRAINT "StateVote_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateVotePosition" ADD CONSTRAINT "StateVotePosition_voteId_fkey" FOREIGN KEY ("voteId") REFERENCES "StateVote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateVotePosition" ADD CONSTRAINT "StateVotePosition_legislatorId_fkey" FOREIGN KEY ("legislatorId") REFERENCES "StateLegislator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

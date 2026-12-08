-- CreateTable
CREATE TABLE "Hearing" (
    "id" TEXT NOT NULL,
    "congressNumber" INTEGER NOT NULL,
    "chamber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "heldDate" DATE,
    "committeeCode" TEXT,
    "committeeName" TEXT,
    "witnesses" TEXT[],
    "listsPresent" BOOLEAN NOT NULL,
    "words" INTEGER NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "Hearing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HearingMember" (
    "hearingId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "present" BOOLEAN NOT NULL,
    "turns" INTEGER NOT NULL,
    "words" INTEGER NOT NULL,

    CONSTRAINT "HearingMember_pkey" PRIMARY KEY ("hearingId","memberId")
);

-- CreateTable
CREATE TABLE "HearingTurn" (
    "id" SERIAL NOT NULL,
    "hearingId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "speaker" TEXT NOT NULL,
    "memberId" TEXT,
    "body" TEXT NOT NULL,

    CONSTRAINT "HearingTurn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Hearing_congressNumber_heldDate_idx" ON "Hearing"("congressNumber", "heldDate");

-- CreateIndex
CREATE INDEX "HearingMember_memberId_idx" ON "HearingMember"("memberId");

-- CreateIndex
CREATE INDEX "HearingTurn_memberId_idx" ON "HearingTurn"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "HearingTurn_hearingId_seq_key" ON "HearingTurn"("hearingId", "seq");

-- AddForeignKey
ALTER TABLE "HearingMember" ADD CONSTRAINT "HearingMember_hearingId_fkey" FOREIGN KEY ("hearingId") REFERENCES "Hearing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HearingMember" ADD CONSTRAINT "HearingMember_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HearingTurn" ADD CONSTRAINT "HearingTurn_hearingId_fkey" FOREIGN KEY ("hearingId") REFERENCES "Hearing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HearingTurn" ADD CONSTRAINT "HearingTurn_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE SET NULL ON UPDATE CASCADE;

-- Full-text search over what was said. Prisma cannot express an index on an expression.
CREATE INDEX "HearingTurn_search_idx" ON "HearingTurn" USING GIN (to_tsvector('english', left("body", 200000)));

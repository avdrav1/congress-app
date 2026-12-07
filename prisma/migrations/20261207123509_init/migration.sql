-- CreateEnum
CREATE TYPE "Chamber" AS ENUM ('HOUSE', 'SENATE');

-- CreateEnum
CREATE TYPE "VoteCast" AS ENUM ('YEA', 'NAY', 'PRESENT', 'NOT_VOTING', 'OTHER');

-- CreateTable
CREATE TABLE "Congress" (
    "number" INTEGER NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER NOT NULL,

    CONSTRAINT "Congress_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "Member" (
    "bioguideId" TEXT NOT NULL,
    "lisId" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "birthday" DATE,
    "party" TEXT,
    "state" TEXT,
    "district" INTEGER,
    "chamber" "Chamber",
    "senateClass" INTEGER,
    "inOffice" BOOLEAN NOT NULL DEFAULT false,
    "officialUrl" TEXT,
    "phone" TEXT,
    "contactForm" TEXT,
    "fecIds" TEXT[],
    "govtrackId" INTEGER,
    "icpsrId" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("bioguideId")
);

-- CreateTable
CREATE TABLE "Term" (
    "id" SERIAL NOT NULL,
    "memberId" TEXT NOT NULL,
    "chamber" "Chamber" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "state" TEXT NOT NULL,
    "district" INTEGER,
    "party" TEXT,
    "senateClass" INTEGER,

    CONSTRAINT "Term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Committee" (
    "systemCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "chamber" TEXT,
    "type" TEXT,

    CONSTRAINT "Committee_pkey" PRIMARY KEY ("systemCode")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "congressNumber" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "originChamber" "Chamber",
    "introducedDate" DATE,
    "sponsorId" TEXT,
    "policyArea" TEXT,
    "subjects" TEXT[],
    "latestActionDate" DATE,
    "latestActionText" TEXT,
    "lawNumber" TEXT,
    "lawType" TEXT,
    "summaryHtml" TEXT,
    "summaryStage" TEXT,
    "summaryDate" DATE,
    "sourceUrl" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3),
    "sourceHash" TEXT NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillVersion" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "url" TEXT,

    CONSTRAINT "BillVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillAction" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "actionDate" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT,
    "actionCode" TEXT,
    "sourceSystem" TEXT,

    CONSTRAINT "BillAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillCommittee" (
    "billId" TEXT NOT NULL,
    "committeeCode" TEXT NOT NULL,

    CONSTRAINT "BillCommittee_pkey" PRIMARY KEY ("billId","committeeCode")
);

-- CreateTable
CREATE TABLE "Cosponsorship" (
    "billId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sponsorshipDate" DATE,
    "isOriginal" BOOLEAN NOT NULL DEFAULT false,
    "withdrawnDate" DATE,

    CONSTRAINT "Cosponsorship_pkey" PRIMARY KEY ("billId","memberId")
);

-- CreateTable
CREATE TABLE "Amendment" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "chamber" "Chamber",
    "sponsorId" TEXT,
    "purpose" TEXT,
    "description" TEXT,
    "submittedDate" DATE,
    "latestActionDate" DATE,
    "latestActionText" TEXT,

    CONSTRAINT "Amendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vote" (
    "id" TEXT NOT NULL,
    "congressNumber" INTEGER NOT NULL,
    "chamber" "Chamber" NOT NULL,
    "session" INTEGER NOT NULL,
    "rollNumber" INTEGER NOT NULL,
    "votedAt" TIMESTAMP(3) NOT NULL,
    "question" TEXT NOT NULL,
    "description" TEXT,
    "result" TEXT NOT NULL,
    "voteType" TEXT,
    "measureRef" TEXT,
    "billId" TEXT,
    "amendmentRef" TEXT,
    "yeas" INTEGER NOT NULL,
    "nays" INTEGER NOT NULL,
    "present" INTEGER NOT NULL,
    "notVoting" INTEGER NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,

    CONSTRAINT "Vote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VotePosition" (
    "voteId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "cast" "VoteCast" NOT NULL,
    "rawCast" TEXT NOT NULL,
    "party" TEXT,
    "state" TEXT,

    CONSTRAINT "VotePosition_pkey" PRIMARY KEY ("voteId","memberId")
);

-- CreateTable
CREATE TABLE "ZipDistrict" (
    "congressNumber" INTEGER NOT NULL,
    "zip" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "district" INTEGER NOT NULL,
    "landArea" BIGINT NOT NULL,

    CONSTRAINT "ZipDistrict_pkey" PRIMARY KEY ("congressNumber","zip","state","district")
);

-- CreateTable
CREATE TABLE "RawDocument" (
    "source" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "etag" TEXT,
    "lastModified" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RawDocument_pkey" PRIMARY KEY ("source","key")
);

-- CreateTable
CREATE TABLE "IngestRun" (
    "id" SERIAL NOT NULL,
    "job" TEXT NOT NULL,
    "congress" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN,
    "stats" JSONB,
    "error" TEXT,

    CONSTRAINT "IngestRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Member_lisId_key" ON "Member"("lisId");

-- CreateIndex
CREATE INDEX "Member_state_chamber_inOffice_idx" ON "Member"("state", "chamber", "inOffice");

-- CreateIndex
CREATE INDEX "Member_state_district_inOffice_idx" ON "Member"("state", "district", "inOffice");

-- CreateIndex
CREATE INDEX "Term_startDate_endDate_idx" ON "Term"("startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "Term_memberId_chamber_startDate_key" ON "Term"("memberId", "chamber", "startDate");

-- CreateIndex
CREATE INDEX "Bill_sponsorId_idx" ON "Bill"("sponsorId");

-- CreateIndex
CREATE INDEX "Bill_latestActionDate_idx" ON "Bill"("latestActionDate");

-- CreateIndex
CREATE INDEX "Bill_policyArea_idx" ON "Bill"("policyArea");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_congressNumber_type_number_key" ON "Bill"("congressNumber", "type", "number");

-- CreateIndex
CREATE INDEX "BillVersion_billId_idx" ON "BillVersion"("billId");

-- CreateIndex
CREATE INDEX "BillAction_billId_actionDate_idx" ON "BillAction"("billId", "actionDate");

-- CreateIndex
CREATE INDEX "Cosponsorship_memberId_idx" ON "Cosponsorship"("memberId");

-- CreateIndex
CREATE INDEX "Amendment_billId_idx" ON "Amendment"("billId");

-- CreateIndex
CREATE INDEX "Vote_billId_idx" ON "Vote"("billId");

-- CreateIndex
CREATE INDEX "Vote_votedAt_idx" ON "Vote"("votedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Vote_congressNumber_chamber_session_rollNumber_key" ON "Vote"("congressNumber", "chamber", "session", "rollNumber");

-- CreateIndex
CREATE INDEX "VotePosition_memberId_idx" ON "VotePosition"("memberId");

-- CreateIndex
CREATE INDEX "ZipDistrict_zip_idx" ON "ZipDistrict"("zip");

-- CreateIndex
CREATE INDEX "IngestRun_job_startedAt_idx" ON "IngestRun"("job", "startedAt");

-- AddForeignKey
ALTER TABLE "Term" ADD CONSTRAINT "Term_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_congressNumber_fkey" FOREIGN KEY ("congressNumber") REFERENCES "Congress"("number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Member"("bioguideId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillVersion" ADD CONSTRAINT "BillVersion_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillAction" ADD CONSTRAINT "BillAction_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillCommittee" ADD CONSTRAINT "BillCommittee_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillCommittee" ADD CONSTRAINT "BillCommittee_committeeCode_fkey" FOREIGN KEY ("committeeCode") REFERENCES "Committee"("systemCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cosponsorship" ADD CONSTRAINT "Cosponsorship_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cosponsorship" ADD CONSTRAINT "Cosponsorship_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Amendment" ADD CONSTRAINT "Amendment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Amendment" ADD CONSTRAINT "Amendment_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Member"("bioguideId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_congressNumber_fkey" FOREIGN KEY ("congressNumber") REFERENCES "Congress"("number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VotePosition" ADD CONSTRAINT "VotePosition_voteId_fkey" FOREIGN KEY ("voteId") REFERENCES "Vote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VotePosition" ADD CONSTRAINT "VotePosition_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE RESTRICT ON UPDATE CASCADE;

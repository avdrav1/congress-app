-- CreateEnum
CREATE TYPE "CallOffice" AS ENUM ('DC', 'DISTRICT');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('SPOKE', 'VOICEMAIL', 'NO_ANSWER', 'DID_NOT_CALL');

-- CreateEnum
CREATE TYPE "CallPosition" AS ENUM ('YES', 'NO', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "MemberOffice" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "phone" TEXT NOT NULL,

    CONSTRAINT "MemberOffice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallReport" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "voteId" TEXT NOT NULL,
    "inDistrict" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportedAt" TIMESTAMP(3),
    "office" "CallOffice",
    "outcome" "CallOutcome",
    "position" "CallPosition",
    "reason" TEXT,
    "reasonStatus" "ModerationStatus",
    "reviewedAt" TIMESTAMP(3),
    "ipHash" TEXT NOT NULL,
    "deviceHash" TEXT NOT NULL,

    CONSTRAINT "CallReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberOffice_memberId_idx" ON "MemberOffice"("memberId");

-- CreateIndex
CREATE INDEX "CallReport_memberId_reportedAt_idx" ON "CallReport"("memberId", "reportedAt");

-- CreateIndex
CREATE INDEX "CallReport_voteId_reportedAt_idx" ON "CallReport"("voteId", "reportedAt");

-- CreateIndex
CREATE INDEX "CallReport_ipHash_idx" ON "CallReport"("ipHash");

-- CreateIndex
CREATE INDEX "CallReport_deviceHash_idx" ON "CallReport"("deviceHash");

-- CreateIndex
CREATE INDEX "CallReport_reasonStatus_reportedAt_idx" ON "CallReport"("reasonStatus", "reportedAt");

-- AddForeignKey
ALTER TABLE "MemberOffice" ADD CONSTRAINT "MemberOffice_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallReport" ADD CONSTRAINT "CallReport_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallReport" ADD CONSTRAINT "CallReport_voteId_fkey" FOREIGN KEY ("voteId") REFERENCES "Vote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

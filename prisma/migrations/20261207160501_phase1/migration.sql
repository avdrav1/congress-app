-- CreateTable
CREATE TABLE "CommitteeSeat" (
    "memberId" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "committeeName" TEXT NOT NULL,
    "committeeUrl" TEXT,
    "title" TEXT,
    "rank" INTEGER,

    CONSTRAINT "CommitteeSeat_pkey" PRIMARY KEY ("memberId","committeeId")
);

-- CreateTable
CREATE TABLE "BillSummary" (
    "billId" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "points" TEXT[],
    "versionType" TEXT,
    "versionDate" TIMESTAMP(3),
    "textUrl" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillSummary_pkey" PRIMARY KEY ("billId")
);

-- CreateTable
CREATE TABLE "Subscriber" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "district" INTEGER NOT NULL,
    "issues" TEXT[],
    "token" TEXT NOT NULL,
    "confirmSentAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "unsubscribedAt" TIMESTAMP(3),
    "lastDigestWeek" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscriber_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscriber_email_key" ON "Subscriber"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Subscriber_token_key" ON "Subscriber"("token");

-- CreateIndex
CREATE INDEX "Bill_introducedDate_idx" ON "Bill"("introducedDate");

-- CreateIndex
CREATE INDEX "BillAction_actionDate_idx" ON "BillAction"("actionDate");

-- AddForeignKey
ALTER TABLE "CommitteeSeat" ADD CONSTRAINT "CommitteeSeat_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("bioguideId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSummary" ADD CONSTRAINT "BillSummary_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

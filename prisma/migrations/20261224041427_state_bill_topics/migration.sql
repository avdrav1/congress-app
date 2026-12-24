-- CreateTable
CREATE TABLE "StateBillTopic" (
    "billId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "titleChars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StateBillTopic_pkey" PRIMARY KEY ("billId")
);

-- CreateIndex
CREATE INDEX "StateBillTopic_topic_idx" ON "StateBillTopic"("topic");

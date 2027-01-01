-- CreateTable
CREATE TABLE "StateNewsMention" (
    "articleId" INTEGER NOT NULL,
    "billId" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "matched" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StateNewsMention_pkey" PRIMARY KEY ("articleId","billId")
);

-- CreateIndex
CREATE INDEX "StateNewsMention_billId_idx" ON "StateNewsMention"("billId");

-- AddForeignKey
ALTER TABLE "StateNewsMention" ADD CONSTRAINT "StateNewsMention_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateNewsMention" ADD CONSTRAINT "StateNewsMention_billId_fkey" FOREIGN KEY ("billId") REFERENCES "StateBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

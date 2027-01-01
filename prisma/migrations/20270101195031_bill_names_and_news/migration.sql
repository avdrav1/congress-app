-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "popularTitles" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "shortTitles" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "NewsArticle" (
    "id" SERIAL NOT NULL,
    "url" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "outlet" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NewsArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsMention" (
    "articleId" INTEGER NOT NULL,
    "billId" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "matched" TEXT NOT NULL,
    "place" TEXT NOT NULL,

    CONSTRAINT "NewsMention_pkey" PRIMARY KEY ("articleId","billId")
);

-- CreateIndex
CREATE UNIQUE INDEX "NewsArticle_url_key" ON "NewsArticle"("url");

-- CreateIndex
CREATE INDEX "NewsArticle_publishedAt_idx" ON "NewsArticle"("publishedAt");

-- CreateIndex
CREATE INDEX "NewsMention_billId_idx" ON "NewsMention"("billId");

-- AddForeignKey
ALTER TABLE "NewsMention" ADD CONSTRAINT "NewsMention_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "NewsArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsMention" ADD CONSTRAINT "NewsMention_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "PageCount" (
    "day" DATE NOT NULL,
    "path" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PageCount_pkey" PRIMARY KEY ("day","path","source")
);

-- CreateTable
CREATE TABLE "EventCount" (
    "day" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EventCount_pkey" PRIMARY KEY ("day","name")
);

-- CreateIndex
CREATE INDEX "PageCount_day_idx" ON "PageCount"("day");

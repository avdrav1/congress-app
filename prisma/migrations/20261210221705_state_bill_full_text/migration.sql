-- AlterTable
ALTER TABLE "StateBillText" ADD COLUMN     "amendment" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "fullNote" TEXT,
ADD COLUMN     "fullUrl" TEXT,
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "StateBillFullText" (
    "billId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "note" TEXT,
    "text" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StateBillFullText_pkey" PRIMARY KEY ("billId")
);

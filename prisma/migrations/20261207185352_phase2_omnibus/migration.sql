-- CreateTable
CREATE TABLE "Provision" (
    "id" SERIAL NOT NULL,
    "billId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "path" TEXT[],
    "heading" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "textUrl" TEXT NOT NULL,

    CONSTRAINT "Provision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvisionMatch" (
    "provisionId" INTEGER NOT NULL,
    "billId" TEXT NOT NULL,
    "ofProvision" INTEGER NOT NULL,
    "ofBill" INTEGER NOT NULL,

    CONSTRAINT "ProvisionMatch_pkey" PRIMARY KEY ("provisionId","billId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Provision_billId_seq_key" ON "Provision"("billId", "seq");

-- CreateIndex
CREATE INDEX "ProvisionMatch_billId_idx" ON "ProvisionMatch"("billId");

-- AddForeignKey
ALTER TABLE "Provision" ADD CONSTRAINT "Provision_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvisionMatch" ADD CONSTRAINT "ProvisionMatch_provisionId_fkey" FOREIGN KEY ("provisionId") REFERENCES "Provision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvisionMatch" ADD CONSTRAINT "ProvisionMatch_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Full-text search over provisions. Prisma cannot describe an expression
-- index, so it lives only in this migration.
CREATE INDEX "Provision_search_idx" ON "Provision" USING GIN (to_tsvector('english', "heading" || ' ' || left("body", 300000)));

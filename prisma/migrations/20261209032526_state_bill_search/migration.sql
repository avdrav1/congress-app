-- CreateIndex
CREATE INDEX "StateBill_latestActionDate_idx" ON "StateBill"("latestActionDate");

-- Search over a state bill's number and title. Not expressible in the Prisma schema.
CREATE INDEX "StateBill_search_idx" ON "StateBill" USING GIN (to_tsvector('english', "identifier" || ' ' || "title"));

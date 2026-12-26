-- Search over a bill's title. Not expressible in the Prisma schema.
CREATE INDEX "Bill_search_idx" ON "Bill" USING GIN (to_tsvector('english', "title"));

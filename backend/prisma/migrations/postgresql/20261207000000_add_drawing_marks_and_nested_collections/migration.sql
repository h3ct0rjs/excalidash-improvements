-- Nested collections: an optional parent on the same table.
ALTER TABLE "Collection" ADD COLUMN "parentId" TEXT;

-- CreateIndex
CREATE INDEX "Collection_parentId_idx" ON "Collection"("parentId");

-- AddForeignKey
ALTER TABLE "Collection" ADD CONSTRAINT "Collection_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Collection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "DrawingMark" (
    "userId" TEXT NOT NULL,
    "drawingId" TEXT NOT NULL,
    "favoritedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "DrawingMark_pkey" PRIMARY KEY ("userId","drawingId")
);

-- CreateIndex
CREATE INDEX "DrawingMark_userId_favoritedAt_idx" ON "DrawingMark"("userId", "favoritedAt");

-- CreateIndex
CREATE INDEX "DrawingMark_userId_lastOpenedAt_idx" ON "DrawingMark"("userId", "lastOpenedAt");

-- CreateIndex
CREATE INDEX "DrawingMark_drawingId_idx" ON "DrawingMark"("drawingId");

-- AddForeignKey
ALTER TABLE "DrawingMark" ADD CONSTRAINT "DrawingMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrawingMark" ADD CONSTRAINT "DrawingMark_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

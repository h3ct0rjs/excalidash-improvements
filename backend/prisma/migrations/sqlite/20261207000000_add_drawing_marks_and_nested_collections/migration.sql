-- Nested collections: an optional parent on the same table.
ALTER TABLE "Collection" ADD COLUMN "parentId" TEXT REFERENCES "Collection" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Collection_parentId_idx" ON "Collection"("parentId");

-- CreateTable
CREATE TABLE "DrawingMark" (
    "userId" TEXT NOT NULL,
    "drawingId" TEXT NOT NULL,
    "favoritedAt" DATETIME,
    "lastOpenedAt" DATETIME,

    PRIMARY KEY ("userId", "drawingId"),
    CONSTRAINT "DrawingMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DrawingMark_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "DrawingMark_userId_favoritedAt_idx" ON "DrawingMark"("userId", "favoritedAt");

-- CreateIndex
CREATE INDEX "DrawingMark_userId_lastOpenedAt_idx" ON "DrawingMark"("userId", "lastOpenedAt");

-- CreateIndex
CREATE INDEX "DrawingMark_drawingId_idx" ON "DrawingMark"("drawingId");

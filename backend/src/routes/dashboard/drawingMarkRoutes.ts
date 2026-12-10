import express from "express";
import { canViewDrawing, getDrawingAccessDetails } from "../../authz/sharing";
import { isTrashCollectionId } from "./trash";
import type { DrawingRouteContext } from "./drawingRouteContext";

// Fork: per-user stars and "recently opened" for drawings. They live in their
// own table and their own URL space so the drawing routes, their caches and
// the Drawing table stay exactly as upstream has them.

export const MAX_FAVORITES = 200;
const MAX_RECENTS = 8;
// Rows read to fill the recents list; some are dropped (trashed, unshared).
const RECENTS_SCAN = 40;

type MarkRow = {
  favoritedAt: Date | null;
  lastOpenedAt: Date | null;
  drawing: {
    id: string;
    name: string;
    userId: string;
    collectionId: string | null;
    updatedAt: Date;
  };
};

export const registerDrawingMarkRoutes = (
  app: express.Express,
  context: DrawingRouteContext,
) => {
  const { prisma, requireAuth, asyncHandler } = context;

  const drawingSelect = {
    id: true,
    name: true,
    userId: true,
    collectionId: true,
    updatedAt: true,
  } as const;

  // Marks outlive the access that allowed them (a share can be revoked, a
  // drawing trashed), so every read checks the drawing is still viewable.
  const isVisible = async (row: MarkRow, userId: string): Promise<boolean> => {
    if (row.drawing.userId === userId) {
      return !isTrashCollectionId(row.drawing.collectionId, userId);
    }
    const details = await getDrawingAccessDetails({
      prisma,
      principal: { kind: "user", userId },
      drawingId: row.drawing.id,
    });
    return !details.trashed && canViewDrawing(details.access);
  };

  const toSummary = (row: MarkRow, userId: string) => ({
    id: row.drawing.id,
    name: row.drawing.name,
    // Another user's collection means nothing in this user's sidebar.
    collectionId:
      row.drawing.userId === userId ? row.drawing.collectionId : null,
    isOwner: row.drawing.userId === userId,
    updatedAt: row.drawing.updatedAt.getTime(),
    favoritedAt: row.favoritedAt?.getTime() ?? null,
    lastOpenedAt: row.lastOpenedAt?.getTime() ?? null,
  });

  const visibleSummaries = async (
    rows: MarkRow[],
    userId: string,
    limit: number,
  ) => {
    const summaries = [];
    for (const row of rows) {
      if (summaries.length >= limit) break;
      if (await isVisible(row, userId)) summaries.push(toSummary(row, userId));
    }
    return summaries;
  };

  // 404 for both "does not exist" and "not yours to see", like the read route.
  const requireViewable = async (
    drawingId: string,
    userId: string,
    res: express.Response,
  ): Promise<boolean> => {
    const details = await getDrawingAccessDetails({
      prisma,
      principal: { kind: "user", userId },
      drawingId,
    });
    if (canViewDrawing(details.access)) return true;
    res.status(404).json({ error: "Drawing not found" });
    return false;
  };

  app.get(
    "/drawing-marks",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: "Unauthorized" });
      const userId = req.user.id;

      const [favoriteRows, recentRows] = await Promise.all([
        prisma.drawingMark.findMany({
          where: { userId, favoritedAt: { not: null } },
          orderBy: { favoritedAt: "desc" },
          take: MAX_FAVORITES,
          select: {
            favoritedAt: true,
            lastOpenedAt: true,
            drawing: { select: drawingSelect },
          },
        }),
        prisma.drawingMark.findMany({
          where: { userId, lastOpenedAt: { not: null } },
          orderBy: { lastOpenedAt: "desc" },
          take: RECENTS_SCAN,
          select: {
            favoritedAt: true,
            lastOpenedAt: true,
            drawing: { select: drawingSelect },
          },
        }),
      ]);

      const [favorites, recents] = await Promise.all([
        visibleSummaries(favoriteRows, userId, MAX_FAVORITES),
        visibleSummaries(recentRows, userId, MAX_RECENTS),
      ]);
      res.setHeader("Cache-Control", "no-store");
      return res.json({ favorites, recents });
    }),
  );

  app.put(
    "/drawing-marks/:id/favorite",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: "Unauthorized" });
      const userId = req.user.id;
      const { id } = req.params;

      const favorite = req.body?.favorite;
      if (typeof favorite !== "boolean") {
        return res.status(400).json({
          error: "Validation error",
          message: "`favorite` must be a boolean",
        });
      }
      if (!(await requireViewable(id, userId, res))) return;

      if (favorite) {
        const count = await prisma.drawingMark.count({
          where: { userId, favoritedAt: { not: null } },
        });
        if (count >= MAX_FAVORITES) {
          return res.status(400).json({
            error: "Validation error",
            message: `You can star at most ${MAX_FAVORITES} drawings`,
          });
        }
      }

      const favoritedAt = favorite ? new Date() : null;
      await prisma.drawingMark.upsert({
        where: { userId_drawingId: { userId, drawingId: id } },
        update: { favoritedAt },
        create: { userId, drawingId: id, favoritedAt },
      });
      return res.json({ success: true, favorite });
    }),
  );

  app.post(
    "/drawing-marks/:id/opened",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: "Unauthorized" });
      const userId = req.user.id;
      const { id } = req.params;
      if (!(await requireViewable(id, userId, res))) return;

      const lastOpenedAt = new Date();
      await prisma.drawingMark.upsert({
        where: { userId_drawingId: { userId, drawingId: id } },
        update: { lastOpenedAt },
        create: { userId, drawingId: id, lastOpenedAt },
      });
      return res.json({ success: true });
    }),
  );
};

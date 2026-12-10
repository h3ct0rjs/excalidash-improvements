// Fork: stars in account backups. The manifest carries an optional
// `favorites` list; importers that do not know it ignore it. Recents are not
// part of a backup.
import type { PrismaClient } from "../../generated/client";
import { MAX_FAVORITES } from "../dashboard/drawingMarkRoutes";

export type BackupFavorite = {
  /** The drawing's id in the exporting account. */
  drawingId: string;
  /** ISO time the star was set. */
  favoritedAt?: string;
};

/** The user's stars on the drawings that go into the backup, newest first. */
export const collectBackupFavorites = async (
  prisma: PrismaClient,
  userId: string,
  exportedDrawingIds: ReadonlySet<string>,
): Promise<BackupFavorite[]> => {
  const marks = await prisma.drawingMark.findMany({
    where: { userId, favoritedAt: { not: null }, drawing: { userId } },
    orderBy: { favoritedAt: "desc" },
    select: { drawingId: true, favoritedAt: true },
  });
  return marks
    .filter((mark) => exportedDrawingIds.has(mark.drawingId))
    .map((mark) => ({
      drawingId: mark.drawingId,
      favoritedAt: mark.favoritedAt!.toISOString(),
    }));
};

/**
 * Reads the manifest's `favorites` leniently: anything that is not a usable
 * entry is dropped, so a damaged section never rejects a backup.
 */
export const readBackupFavorites = (raw: unknown): BackupFavorite[] => {
  if (!Array.isArray(raw)) return [];
  const favorites: BackupFavorite[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const { drawingId, favoritedAt } = entry as Record<string, unknown>;
    if (typeof drawingId !== "string" || drawingId.length === 0) continue;
    if (drawingId.length > 200 || seen.has(drawingId)) continue;
    seen.add(drawingId);
    favorites.push({
      drawingId,
      favoritedAt: typeof favoritedAt === "string" ? favoritedAt : undefined,
    });
    // Far more than an account can hold; the rest could not be applied anyway.
    if (favorites.length >= MAX_FAVORITES * 5) break;
  }
  return favorites;
};

/**
 * Stars the imported drawings that were starred in the backup.
 * `importedDrawingIds` maps each drawing id of the manifest to the id the
 * import gave it; favorites of anything else are skipped. Stars the account
 * already has are kept as they are, and the account's limit still applies.
 * Returns how many stars were added.
 */
export const restoreBackupFavorites = async (
  prisma: PrismaClient,
  userId: string,
  favorites: BackupFavorite[],
  importedDrawingIds: ReadonlyMap<string, string>,
): Promise<number> => {
  if (favorites.length === 0) return 0;
  const existing = await prisma.drawingMark.findMany({
    where: { userId, favoritedAt: { not: null } },
    select: { drawingId: true },
  });
  const starred = new Set(existing.map((mark) => mark.drawingId));
  let restored = 0;
  for (const favorite of favorites) {
    if (starred.size >= MAX_FAVORITES) break;
    const drawingId = importedDrawingIds.get(favorite.drawingId);
    if (!drawingId || starred.has(drawingId)) continue;
    // Only ever the importing user's own drawing.
    const drawing = await prisma.drawing.findFirst({
      where: { id: drawingId, userId },
      select: { id: true },
    });
    if (!drawing) continue;
    const time = favorite.favoritedAt ? Date.parse(favorite.favoritedAt) : NaN;
    const favoritedAt =
      Number.isFinite(time) && time <= Date.now() ? new Date(time) : new Date();
    await prisma.drawingMark.upsert({
      where: { userId_drawingId: { userId, drawingId } },
      update: { favoritedAt },
      create: { userId, drawingId, favoritedAt },
    });
    starred.add(drawingId);
    restored += 1;
  }
  return restored;
};

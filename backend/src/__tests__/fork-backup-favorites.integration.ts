import { afterAll, beforeAll, describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PrismaClient } from "../generated/client";
import { readBackupFavorites } from "../routes/importExport/backupFavorites";
import { excalidashManifestSchemaV1 } from "../routes/importExport/shared";
import { getTestPrisma, setupTestDb } from "./testUtils";
import {
  createForkSession,
  enableAuth,
  forkCall,
  type ForkSession,
} from "./forkSessions";

// Fork: the user's stars travel in the account backup.

describe("readBackupFavorites", () => {
  it("keeps usable entries and drops the rest", () => {
    expect(readBackupFavorites(undefined)).toEqual([]);
    expect(readBackupFavorites("stars")).toEqual([]);
    expect(readBackupFavorites({ drawingId: "a" })).toEqual([]);
    expect(
      readBackupFavorites([
        { drawingId: "a", favoritedAt: "2026-01-02T03:04:05.000Z" },
        { drawingId: "a" },
        { drawingId: "" },
        { drawingId: 7 },
        null,
        "b",
        { drawingId: "c", favoritedAt: 12 },
      ]),
    ).toEqual([
      { drawingId: "a", favoritedAt: "2026-01-02T03:04:05.000Z" },
      { drawingId: "c", favoritedAt: undefined },
    ]);
  });
});

describe("Fork: favorites in account backups", () => {
  let prisma: PrismaClient;
  let app: any;
  let source: ForkSession;
  let target: ForkSession;

  const createDrawing = (userId: string, name: string) =>
    prisma.drawing.create({
      data: {
        name,
        elements: JSON.stringify([
          { id: "el1", type: "rectangle", x: 0, y: 0, width: 5, height: 5 },
        ]),
        appState: "{}",
        files: "{}",
        userId,
      },
      select: { id: true, name: true },
    });

  const star = (userId: string, drawingId: string, favoritedAt: Date) =>
    prisma.drawingMark.create({ data: { userId, drawingId, favoritedAt } });

  const downloadBackup = (session: ForkSession): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      forkCall(session, "get", "/export/excalidash")
        .buffer(true)
        .parse(
          (res: any, callback: (err: Error | null, body: Buffer) => void) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
            res.on("end", () => callback(null, Buffer.concat(chunks)));
            res.on("error", (err: Error) => callback(err, Buffer.alloc(0)));
          },
        )
        .end((err: Error | null, res: any) =>
          err ? reject(err) : resolve(res.body as Buffer),
        );
    });

  const readManifest = async (archive: Buffer) => {
    const zip = await JSZip.loadAsync(archive);
    return JSON.parse(
      await zip.file("excalidash.manifest.json")!.async("string"),
    );
  };

  /** The same backup with its manifest changed by `change`. */
  const withManifest = async (
    archive: Buffer,
    change: (manifest: any) => void,
  ): Promise<Buffer> => {
    const zip = await JSZip.loadAsync(archive);
    const manifest = JSON.parse(
      await zip.file("excalidash.manifest.json")!.async("string"),
    );
    change(manifest);
    zip.file("excalidash.manifest.json", JSON.stringify(manifest));
    return zip.generateAsync({ type: "nodebuffer" });
  };

  const importBackup = (session: ForkSession, archive: Buffer) =>
    forkCall(session, "post", "/import/excalidash").attach(
      "archive",
      archive,
      "backup.excalidash",
    );

  const favoriteNames = async (session: ForkSession): Promise<string[]> => {
    const marks = await forkCall(session, "get", "/drawing-marks");
    expect(marks.status).toBe(200);
    return marks.body.favorites.map((drawing: any) => drawing.name);
  };

  const clearAccount = async (userId: string) => {
    await prisma.drawingMark.deleteMany({ where: { userId } });
    await prisma.drawing.deleteMany({ where: { userId } });
  };

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));
    await enableAuth(prisma);
    source = await createForkSession(prisma, app, "source-backup@test.local");
    target = await createForkSession(prisma, app, "target-backup@test.local");
  }, 120000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("exports the stars of the user's own drawings", async () => {
    await clearAccount(source.user.id);
    await clearAccount(target.user.id);
    const starred = await createDrawing(source.user.id, "Starred");
    await createDrawing(source.user.id, "Plain");
    const foreign = await createDrawing(target.user.id, "Someone else's");
    await prisma.drawingPermission.create({
      data: {
        drawingId: foreign.id,
        granteeUserId: source.user.id,
        permission: "view",
        createdByUserId: target.user.id,
      },
    });
    const at = new Date("2026-03-04T05:06:07.000Z");
    await star(source.user.id, starred.id, at);
    // A star on a drawing that is not in the backup is left out.
    await star(source.user.id, foreign.id, at);
    // A row that only records "opened" is not a star.
    await prisma.drawingMark.create({
      data: {
        userId: target.user.id,
        drawingId: foreign.id,
        lastOpenedAt: at,
      },
    });

    const manifest = await readManifest(await downloadBackup(source));
    expect(manifest.formatVersion).toBe(1);
    expect(manifest.favorites).toEqual([
      { drawingId: starred.id, favoritedAt: at.toISOString() },
    ]);
    expect(excalidashManifestSchemaV1.safeParse(manifest).success).toBe(true);
  });

  it("restores the stars onto the ids the import creates", async () => {
    await clearAccount(source.user.id);
    await clearAccount(target.user.id);
    const first = await createDrawing(source.user.id, "First star");
    const second = await createDrawing(source.user.id, "Second star");
    await createDrawing(source.user.id, "No star");
    const firstAt = new Date("2026-02-01T00:00:00.000Z");
    const secondAt = new Date("2026-02-02T00:00:00.000Z");
    await star(source.user.id, first.id, firstAt);
    await star(source.user.id, second.id, secondAt);
    await prisma.drawingMark.update({
      where: {
        userId_drawingId: { userId: source.user.id, drawingId: first.id },
      },
      data: { lastOpenedAt: new Date() },
    });
    const archive = await downloadBackup(source);

    // The source's drawings still exist, so the other account gets new ids.
    const imported = await importBackup(target, archive);
    expect(imported.status).toBe(200);
    expect(imported.body.drawings).toEqual({
      created: 3,
      updated: 0,
      idConflicts: 3,
    });
    expect(imported.body.favorites).toEqual({ restored: 2 });

    const marks = await prisma.drawingMark.findMany({
      where: { userId: target.user.id },
      include: { drawing: { select: { name: true, userId: true } } },
      orderBy: { favoritedAt: "desc" },
    });
    expect(marks.map((mark) => mark.drawing.name)).toEqual([
      "Second star",
      "First star",
    ]);
    for (const mark of marks) {
      expect(mark.drawing.userId).toBe(target.user.id);
      expect([first.id, second.id]).not.toContain(mark.drawingId);
      // Recents are not restored.
      expect(mark.lastOpenedAt).toBeNull();
    }
    expect(marks.map((mark) => mark.favoritedAt?.toISOString())).toEqual([
      secondAt.toISOString(),
      firstAt.toISOString(),
    ]);
    expect(await favoriteNames(target)).toEqual(["Second star", "First star"]);

    // The source account is untouched.
    expect(
      await prisma.drawingMark.count({ where: { userId: source.user.id } }),
    ).toBe(2);
  });

  it("restores the stars of an emptied account under the same ids", async () => {
    await clearAccount(source.user.id);
    await clearAccount(target.user.id);
    const drawing = await createDrawing(source.user.id, "Comes back");
    await star(source.user.id, drawing.id, new Date("2026-01-01T00:00:00Z"));
    const archive = await downloadBackup(source);
    await clearAccount(source.user.id);

    const imported = await importBackup(source, archive);
    expect(imported.status).toBe(200);
    expect(imported.body.favorites).toEqual({ restored: 1 });
    expect(await favoriteNames(source)).toEqual(["Comes back"]);

    // Importing again changes nothing, and does not move the star's time.
    const again = await importBackup(source, archive);
    expect(again.status).toBe(200);
    expect(again.body.favorites).toEqual({ restored: 0 });
    const mark = await prisma.drawingMark.findUnique({
      where: {
        userId_drawingId: { userId: source.user.id, drawingId: drawing.id },
      },
    });
    expect(mark?.favoritedAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("imports a backup without the section as before", async () => {
    await clearAccount(source.user.id);
    await clearAccount(target.user.id);
    const drawing = await createDrawing(source.user.id, "Old backup");
    await star(source.user.id, drawing.id, new Date());
    const archive = await withManifest(
      await downloadBackup(source),
      (manifest) => {
        delete manifest.favorites;
      },
    );
    expect((await readManifest(archive)).favorites).toBeUndefined();

    const verified = await forkCall(
      target,
      "post",
      "/import/excalidash/verify",
    ).attach("archive", archive, "backup.excalidash");
    expect(verified.status).toBe(200);
    expect(verified.body.valid).toBe(true);

    const imported = await importBackup(target, archive);
    expect(imported.status).toBe(200);
    expect(imported.body.success).toBe(true);
    expect(imported.body.drawings.created).toBe(1);
    expect(imported.body.favorites).toEqual({ restored: 0 });
    expect(await favoriteNames(target)).toEqual([]);
  });

  it("skips favorites that do not resolve and never fails the import", async () => {
    await clearAccount(source.user.id);
    await clearAccount(target.user.id);
    const drawing = await createDrawing(source.user.id, "Kept");
    const notInBackup = await createDrawing(target.user.id, "Already here");
    await star(source.user.id, drawing.id, new Date());
    const original = await downloadBackup(source);

    const odd = await withManifest(original, (manifest) => {
      manifest.favorites = [
        { drawingId: "does-not-exist" },
        // A drawing of the importing account that the backup does not hold.
        { drawingId: notInBackup.id },
        { drawingId: 42 },
        "nonsense",
        { drawingId: drawing.id, favoritedAt: "not a date" },
      ];
    });
    const imported = await importBackup(target, odd);
    expect(imported.status).toBe(200);
    expect(imported.body.favorites).toEqual({ restored: 1 });
    expect(await favoriteNames(target)).toEqual(["Kept"]);

    await clearAccount(target.user.id);
    const broken = await withManifest(original, (manifest) => {
      manifest.favorites = { drawingId: drawing.id };
    });
    const second = await importBackup(target, broken);
    expect(second.status).toBe(200);
    expect(second.body.drawings.created).toBe(1);
    expect(second.body.favorites).toEqual({ restored: 0 });
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import bcrypt from "bcrypt";
import jwt, { SignOptions } from "jsonwebtoken";
import { StringValue } from "ms";
import { PrismaClient } from "../generated/client";
import { config } from "../config";
import {
  checkParent,
  MAX_COLLECTION_DEPTH,
} from "../routes/dashboard/collectionTree";
import { getUserTrashCollectionId } from "../routes/dashboard/trash";
import { getTestPrisma, setupTestDb } from "./testUtils";

// Fork features: stars and recents (DrawingMark) and nested collections.

describe("checkParent", () => {
  const tree = [
    { id: "a", parentId: null },
    { id: "b", parentId: "a" },
    { id: "c", parentId: "b" },
    { id: "d", parentId: null },
  ];

  it("accepts the top level and an unrelated collection", () => {
    expect(checkParent(tree, "c", null)).toBeNull();
    expect(checkParent(tree, "c", "d")).toBeNull();
    expect(checkParent(tree, null, "c")).toBeNull();
  });

  it("rejects an unknown parent", () => {
    expect(checkParent(tree, "a", "missing")).toBe("not_found");
  });

  it("rejects itself and its own descendants", () => {
    expect(checkParent(tree, "a", "a")).toBe("cycle");
    expect(checkParent(tree, "a", "c")).toBe("cycle");
  });

  it("counts the moved subtree against the depth limit", () => {
    const chain = Array.from({ length: MAX_COLLECTION_DEPTH }, (_, i) => ({
      id: `n${i}`,
      parentId: i === 0 ? null : `n${i - 1}`,
    }));
    const deepest = `n${MAX_COLLECTION_DEPTH - 1}`;
    expect(checkParent(chain, null, deepest)).toBe("too_deep");
    expect(
      checkParent([...chain, { id: "x", parentId: null }], "x", deepest),
    ).toBe("too_deep");
    // A two-level subtree does not fit under the second to last level either.
    expect(
      checkParent(
        [...chain, { id: "x", parentId: null }, { id: "y", parentId: "x" }],
        "x",
        `n${MAX_COLLECTION_DEPTH - 2}`,
      ),
    ).toBe("too_deep");
  });
});

describe("Fork: drawing marks and nested collections", () => {
  const userAgent = "vitest-fork-marks";
  let prisma: PrismaClient;
  let app: any;

  type Session = {
    user: { id: string; email: string };
    token: string;
    agent: any;
    csrfHeader: string;
    csrfToken: string;
  };
  let owner: Session;
  let other: Session;

  const createSession = async (email: string, name: string) => {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash("password123", 10),
        name,
        role: "USER",
        isActive: true,
      },
      select: { id: true, email: true },
    });
    const signOptions: SignOptions = {
      expiresIn: config.jwtAccessExpiresIn as StringValue,
    };
    const token = jwt.sign(
      { userId: user.id, email: user.email, type: "access" },
      config.jwtSecret,
      signOptions,
    );
    const agent = request.agent(app);
    const csrf = await agent.get("/csrf-token").set("User-Agent", userAgent);
    return {
      user,
      token,
      agent,
      csrfHeader: csrf.body.header,
      csrfToken: csrf.body.token,
    } as Session;
  };

  const call = (
    session: Session,
    method: "get" | "post" | "put" | "delete",
    url: string,
    body?: unknown,
  ) => {
    const req = session.agent[method](url)
      .set("User-Agent", userAgent)
      .set("Authorization", `Bearer ${session.token}`)
      .set(session.csrfHeader, session.csrfToken);
    return body === undefined ? req : req.send(body);
  };

  const createDrawing = (userId: string, collectionId: string | null = null) =>
    prisma.drawing.create({
      data: {
        name: `Drawing ${Math.random().toString(16).slice(2)}`,
        elements: "[]",
        appState: "{}",
        files: "{}",
        userId,
        collectionId,
      },
      select: { id: true, name: true },
    });

  const createCollection = async (
    session: Session,
    name: string,
    parentId?: string | null,
  ) => {
    const response = await call(session, "post", "/collections", {
      name,
      ...(parentId === undefined ? {} : { parentId }),
    });
    return response;
  };

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));
    await prisma.systemConfig.upsert({
      where: { id: "default" },
      update: { authEnabled: true, registrationEnabled: false },
      create: { id: "default", authEnabled: true, registrationEnabled: false },
    });
    owner = await createSession("owner-marks@test.local", "Marks Owner");
    other = await createSession("other-marks@test.local", "Marks Other");
  }, 120000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("favorites and recents", () => {
    it("stars and unstars a drawing", async () => {
      const drawing = await createDrawing(owner.user.id);

      const star = await call(
        owner,
        "put",
        `/drawing-marks/${drawing.id}/favorite`,
        { favorite: true },
      );
      expect(star.status).toBe(200);

      let marks = await call(owner, "get", "/drawing-marks");
      expect(marks.status).toBe(200);
      expect(marks.body.favorites.map((d: any) => d.id)).toContain(drawing.id);
      const entry = marks.body.favorites.find((d: any) => d.id === drawing.id);
      expect(entry.name).toBe(drawing.name);
      expect(entry.isOwner).toBe(true);

      const unstar = await call(
        owner,
        "put",
        `/drawing-marks/${drawing.id}/favorite`,
        { favorite: false },
      );
      expect(unstar.status).toBe(200);
      marks = await call(owner, "get", "/drawing-marks");
      expect(marks.body.favorites.map((d: any) => d.id)).not.toContain(
        drawing.id,
      );
    });

    it("validates the body and requires a CSRF token", async () => {
      const drawing = await createDrawing(owner.user.id);
      const invalid = await call(
        owner,
        "put",
        `/drawing-marks/${drawing.id}/favorite`,
        { favorite: "yes" },
      );
      expect(invalid.status).toBe(400);

      const noCsrf = await request(app)
        .put(`/drawing-marks/${drawing.id}/favorite`)
        .set("User-Agent", userAgent)
        .set("Authorization", `Bearer ${owner.token}`)
        .send({ favorite: true });
      expect(noCsrf.status).toBe(403);

      const anonymous = await request(app)
        .get("/drawing-marks")
        .set("User-Agent", userAgent);
      expect(anonymous.status).toBe(401);
    });

    it("keeps each user's marks to themselves and hides foreign drawings", async () => {
      const drawing = await createDrawing(owner.user.id);
      await call(owner, "put", `/drawing-marks/${drawing.id}/favorite`, {
        favorite: true,
      });

      const foreignStar = await call(
        other,
        "put",
        `/drawing-marks/${drawing.id}/favorite`,
        { favorite: true },
      );
      expect(foreignStar.status).toBe(404);
      const foreignOpen = await call(
        other,
        "post",
        `/drawing-marks/${drawing.id}/opened`,
      );
      expect(foreignOpen.status).toBe(404);

      const marks = await call(other, "get", "/drawing-marks");
      expect(marks.body.favorites).toEqual([]);
      expect(marks.body.recents).toEqual([]);
    });

    it("lets a recipient star a shared drawing and drops it once unshared", async () => {
      const drawing = await createDrawing(owner.user.id);
      const permission = await prisma.drawingPermission.create({
        data: {
          drawingId: drawing.id,
          granteeUserId: other.user.id,
          permission: "view",
          createdByUserId: owner.user.id,
        },
      });

      const star = await call(
        other,
        "put",
        `/drawing-marks/${drawing.id}/favorite`,
        { favorite: true },
      );
      expect(star.status).toBe(200);
      let marks = await call(other, "get", "/drawing-marks");
      const entry = marks.body.favorites.find((d: any) => d.id === drawing.id);
      expect(entry).toBeTruthy();
      expect(entry.isOwner).toBe(false);
      expect(entry.collectionId).toBeNull();

      await prisma.drawingPermission.delete({ where: { id: permission.id } });
      marks = await call(other, "get", "/drawing-marks");
      expect(marks.body.favorites.map((d: any) => d.id)).not.toContain(
        drawing.id,
      );
    });

    it("lists recently opened drawings newest first, without trashed ones", async () => {
      const first = await createDrawing(owner.user.id);
      const second = await createDrawing(owner.user.id);
      const trashed = await createDrawing(owner.user.id);

      for (const id of [first.id, second.id, trashed.id, first.id]) {
        const opened = await call(owner, "post", `/drawing-marks/${id}/opened`);
        expect(opened.status).toBe(200);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      const trashId = getUserTrashCollectionId(owner.user.id);
      await prisma.collection.upsert({
        where: { id: trashId },
        update: {},
        create: { id: trashId, name: "Trash", userId: owner.user.id },
      });
      await prisma.drawing.update({
        where: { id: trashed.id },
        data: { collectionId: trashId },
      });

      const marks = await call(owner, "get", "/drawing-marks");
      const ids = marks.body.recents.map((d: any) => d.id);
      expect(ids.slice(0, 2)).toEqual([first.id, second.id]);
      expect(ids).not.toContain(trashed.id);
      expect(marks.body.recents.length).toBeLessThanOrEqual(8);
    });

    it("removes the marks with the drawing", async () => {
      const drawing = await createDrawing(owner.user.id);
      await call(owner, "put", `/drawing-marks/${drawing.id}/favorite`, {
        favorite: true,
      });
      await prisma.drawing.delete({ where: { id: drawing.id } });
      expect(
        await prisma.drawingMark.count({ where: { drawingId: drawing.id } }),
      ).toBe(0);
    });
  });

  describe("nested collections", () => {
    it("creates a subcollection and returns the tree to its owner", async () => {
      const parent = await createCollection(owner, "Parent");
      expect(parent.status).toBe(200);
      expect(parent.body.parentId).toBeNull();
      const child = await createCollection(owner, "Child", parent.body.id);
      expect(child.status).toBe(200);
      expect(child.body.parentId).toBe(parent.body.id);

      const list = await call(owner, "get", "/collections");
      const listed = list.body.find((c: any) => c.id === child.body.id);
      expect(listed.parentId).toBe(parent.body.id);
    });

    it("rejects a parent that is missing, foreign or the trash", async () => {
      const missing = await createCollection(owner, "Orphan", "no-such-id");
      expect(missing.status).toBe(404);

      const foreign = await createCollection(other, "Foreign");
      const stolen = await createCollection(owner, "Thief", foreign.body.id);
      expect(stolen.status).toBe(404);

      await call(owner, "get", "/collections"); // makes sure the trash exists
      const inTrash = await createCollection(
        owner,
        "Trashed",
        getUserTrashCollectionId(owner.user.id),
      );
      expect(inTrash.status).toBe(404);

      const invalid = await call(owner, "post", "/collections", {
        name: "Bad",
        parentId: 42,
      });
      expect(invalid.status).toBe(400);
    });

    it("moves a collection, and refuses loops", async () => {
      const a = (await createCollection(owner, "A")).body;
      const b = (await createCollection(owner, "B", a.id)).body;
      const c = (await createCollection(owner, "C")).body;

      const move = await call(owner, "put", `/collections/${c.id}`, {
        parentId: b.id,
      });
      expect(move.status).toBe(200);
      expect(move.body.parentId).toBe(b.id);
      expect(move.body.name).toBe("C");

      const loop = await call(owner, "put", `/collections/${a.id}`, {
        parentId: c.id,
      });
      expect(loop.status).toBe(400);
      const self = await call(owner, "put", `/collections/${a.id}`, {
        parentId: a.id,
      });
      expect(self.status).toBe(400);

      const toTop = await call(owner, "put", `/collections/${c.id}`, {
        parentId: null,
      });
      expect(toTop.status).toBe(200);
      expect(toTop.body.parentId).toBeNull();
    });

    it("still renames with only a name, keeping the parent", async () => {
      const parent = (await createCollection(owner, "Rename Parent")).body;
      const child = (await createCollection(owner, "Before", parent.id)).body;
      const renamed = await call(owner, "put", `/collections/${child.id}`, {
        name: "After",
      });
      expect(renamed.status).toBe(200);
      expect(renamed.body.name).toBe("After");
      expect(renamed.body.parentId).toBe(parent.id);

      const empty = await call(owner, "put", `/collections/${child.id}`, {});
      expect(empty.status).toBe(400);
    });

    it("enforces the depth limit", async () => {
      let parentId: string | null = null;
      for (let level = 1; level <= MAX_COLLECTION_DEPTH; level++) {
        const created = await createCollection(owner, `L${level}`, parentId);
        expect(created.status).toBe(200);
        parentId = created.body.id;
      }
      const tooDeep = await createCollection(owner, "Too deep", parentId);
      expect(tooDeep.status).toBe(400);
    });

    it("moves subcollections up when their parent is deleted", async () => {
      const top = (await createCollection(owner, "Top")).body;
      const middle = (await createCollection(owner, "Middle", top.id)).body;
      const leaf = (await createCollection(owner, "Leaf", middle.id)).body;
      const drawing = await createDrawing(owner.user.id, middle.id);

      const removed = await call(owner, "delete", `/collections/${middle.id}`);
      expect(removed.status).toBe(200);

      const after = await prisma.collection.findUnique({
        where: { id: leaf.id },
      });
      expect(after?.parentId).toBe(top.id);
      const moved = await prisma.drawing.findUnique({
        where: { id: drawing.id },
      });
      expect(moved?.collectionId).toBeNull();
    });

    it("shows a shared subcollection flat to the recipient", async () => {
      const parent = (await createCollection(owner, "Shared Parent")).body;
      const child = (await createCollection(owner, "Shared Child", parent.id))
        .body;
      const share = await call(
        owner,
        "post",
        `/collections/${child.id}/shares`,
        {
          identifier: other.user.email,
          role: "view",
        },
      );
      expect(share.status).toBe(200);

      const list = await call(other, "get", "/collections");
      const ids = list.body.map((c: any) => c.id);
      expect(ids).toContain(child.id);
      expect(ids).not.toContain(parent.id);
      expect(list.body.find((c: any) => c.id === child.id).parentId).toBeNull();

      const move = await call(other, "put", `/collections/${child.id}`, {
        parentId: null,
      });
      expect(move.status).toBe(404);
    });
  });
});

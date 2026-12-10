import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../generated/client";
import {
  buildContentSnippet,
  contentPrefilterFragment,
  CONTENT_SEARCH_MAX_CANDIDATES,
  CONTENT_SNIPPET_MAX,
  findContentMatch,
  resolveContentSearchTerm,
  scanContentMatches,
} from "../routes/dashboard/drawingContentSearch";
import { getTestPrisma, setupTestDb } from "./testUtils";
import {
  createForkSession,
  enableAuth,
  forkCall,
  type ForkSession,
} from "./forkSessions";

// Fork: search inside drawings (`searchContent=1` on the drawing lists).

const textElement = (text: string, extra: Record<string, unknown> = {}) => ({
  id: `text-${Math.random().toString(16).slice(2)}`,
  type: "text",
  x: 0,
  y: 0,
  text,
  originalText: text,
  isDeleted: false,
  ...extra,
});
const frameElement = (name: string | null) => ({
  id: `frame-${Math.random().toString(16).slice(2)}`,
  type: "frame",
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  name,
  isDeleted: false,
});
const rectangle = () => ({
  id: "rectangle-shape-id",
  type: "rectangle",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  isDeleted: false,
});

describe("content search helpers", () => {
  it("accepts the parameter only with a term of 2 to 100 characters", () => {
    expect(resolveContentSearchTerm("1", "ab")).toBe("ab");
    expect(resolveContentSearchTerm("true", "ab")).toBe("ab");
    expect(resolveContentSearchTerm(undefined, "ab")).toBeNull();
    expect(resolveContentSearchTerm("0", "ab")).toBeNull();
    expect(resolveContentSearchTerm(["1"], "ab")).toBeNull();
    expect(resolveContentSearchTerm("1", undefined)).toBeNull();
    expect(resolveContentSearchTerm("1", "a")).toBeNull();
    expect(resolveContentSearchTerm("1", "a".repeat(100))).not.toBeNull();
    expect(resolveContentSearchTerm("1", "a".repeat(101))).toBeNull();
  });

  it("keeps LIKE wildcards and backslashes out of the prefilter", () => {
    expect(contentPrefilterFragment("budget")).toBe("budget");
    expect(contentPrefilterFragment("100% done")).toBe(" done");
    expect(contentPrefilterFragment("snake_case_name")).toBe("snake");
    expect(contentPrefilterFragment('say "hi"')).toBe("say ");
    expect(contentPrefilterFragment("%_")).toBe("");
  });

  it("matches text, original text and frame names only", () => {
    const json = JSON.stringify([
      rectangle(),
      textElement("Quarterly Budget"),
      frameElement("Roadmap 2027"),
    ]);
    expect(findContentMatch(json, "budget")).toBe("Quarterly Budget");
    expect(findContentMatch(json, "ROADMAP")).toBe("Roadmap 2027");
    // JSON keys, element types, ids and colours are not content.
    for (const term of [
      "rectangle",
      "type",
      "strokeColor",
      "shape-id",
      "1e1e1e",
      "transparent",
      "isDeleted",
    ]) {
      expect(findContentMatch(json, term)).toBeNull();
    }
  });

  it("uses the unwrapped text of a wrapped label", () => {
    const json = JSON.stringify([
      textElement("quarterly\nbudget", { originalText: "quarterly budget" }),
    ]);
    expect(findContentMatch(json, "quarterly budget")).toBe("quarterly budget");
  });

  it("ignores deleted elements and anything that is not an element list", () => {
    const deleted = JSON.stringify([
      textElement("secret plan", { isDeleted: true }),
    ]);
    expect(findContentMatch(deleted, "secret")).toBeNull();
    expect(findContentMatch("not json", "secret")).toBeNull();
    expect(findContentMatch('{"text":"secret"}', "secret")).toBeNull();
    expect(findContentMatch(null, "secret")).toBeNull();
    expect(findContentMatch('[null, 3, "secret"]', "secret")).toBeNull();
  });

  it("cuts a long text to a snippet around the match", () => {
    const text = `${"a ".repeat(200)}needle ${"b ".repeat(200)}`.trim();
    const snippet = findContentMatch(
      JSON.stringify([textElement(text)]),
      "NEEDLE",
    )!;
    expect(snippet.length).toBeLessThanOrEqual(CONTENT_SNIPPET_MAX);
    expect(snippet).toContain("needle");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);

    expect(buildContentSnippet("short", 0, 5)).toBe("short");
    const atEnd = buildContentSnippet(`${"x".repeat(300)}end`, 300, 3);
    expect(atEnd.length).toBeLessThanOrEqual(CONTENT_SNIPPET_MAX);
    expect(atEnd.endsWith("end")).toBe(true);
    const atStart = buildContentSnippet(`start${"x".repeat(300)}`, 0, 5);
    expect(atStart.startsWith("start")).toBe(true);
    expect(atStart.length).toBeLessThanOrEqual(CONTENT_SNIPPET_MAX);
  });

  it("parses at most the cap and says when there were more", async () => {
    const all = Array.from({ length: 7 }, (_, i) => `d${i}`);
    const loaded: string[] = [];
    const result = await scanContentMatches({
      term: "hit",
      maxCandidates: 5,
      listCandidateIds: async (take) => all.slice(0, take),
      loadElements: async (ids) => {
        loaded.push(...ids);
        return ids.map((id) => ({
          id,
          elements: JSON.stringify([textElement(id === "d1" ? "miss" : "hit")]),
        }));
      },
    });
    expect(result.truncated).toBe(true);
    expect(loaded).toEqual(all.slice(0, 5));
    expect([...result.matches.keys()]).toEqual(["d0", "d2", "d3", "d4"]);

    const small = await scanContentMatches({
      term: "hit",
      maxCandidates: 5,
      listCandidateIds: async (take) => all.slice(0, 5).slice(0, take),
      loadElements: async () => [],
    });
    expect(small.truncated).toBe(false);
  });
});

describe("Fork: search inside drawings", () => {
  let prisma: PrismaClient;
  let app: any;
  let owner: ForkSession;
  let other: ForkSession;
  let counter = 0;

  // Lists are cached per user and term; every test searches for its own word.
  const uniqueWord = () => `zq${(++counter).toString(36)}w${Date.now() % 1e6}`;

  const createDrawing = (
    userId: string,
    name: string,
    elements: unknown[],
    collectionId: string | null = null,
  ) =>
    prisma.drawing.create({
      data: {
        name,
        elements: JSON.stringify(elements),
        appState: "{}",
        files: "{}",
        userId,
        collectionId,
      },
      select: { id: true, name: true },
    });

  const list = (
    session: ForkSession,
    query: Record<string, string>,
    path = "/drawings",
  ) => forkCall(session, "get", path).query(query);

  const ids = (response: any): string[] =>
    response.body.drawings.map((drawing: any) => drawing.id);

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));
    await enableAuth(prisma);
    owner = await createForkSession(prisma, app, "owner-search@test.local");
    other = await createForkSession(prisma, app, "other-search@test.local");
  }, 120000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("matches by name only unless asked, and keeps the old response shape", async () => {
    const word = uniqueWord();
    const drawing = await createDrawing(owner.user.id, "Plain name", [
      textElement(`the ${word} plan`),
    ]);

    const byName = await list(owner, { search: word });
    expect(byName.status).toBe(200);
    expect(ids(byName)).not.toContain(drawing.id);
    expect(byName.body.totalCount).toBe(0);
    expect(Object.keys(byName.body).sort()).toEqual(
      ["drawings", "limit", "offset", "totalCount"].sort(),
    );

    const byContent = await list(owner, { search: word, searchContent: "1" });
    expect(byContent.status).toBe(200);
    expect(ids(byContent)).toEqual([drawing.id]);
    expect(byContent.body.totalCount).toBe(1);
    expect(byContent.body.contentSearchTruncated).toBe(false);
    expect(byContent.body.drawings[0].contentMatch).toBe(`the ${word} plan`);
    // Still a summary: the scene itself is not sent.
    expect(byContent.body.drawings[0].elements).toBeUndefined();
  });

  it("matches frame names and ignores case", async () => {
    const word = uniqueWord();
    const drawing = await createDrawing(owner.user.id, "Frames", [
      rectangle(),
      frameElement(`Sprint ${word.toUpperCase()} board`),
    ]);
    const response = await list(owner, {
      search: word.toLowerCase(),
      searchContent: "1",
    });
    expect(ids(response)).toEqual([drawing.id]);
    expect(response.body.drawings[0].contentMatch).toBe(
      `Sprint ${word.toUpperCase()} board`,
    );
  });

  it("does not match JSON keys, element types or ids", async () => {
    const word = uniqueWord();
    await createDrawing(owner.user.id, `Shapes ${word}`, [
      rectangle(),
      { ...rectangle(), id: `${word}-element-id` },
    ]);
    for (const term of [
      "rectangle",
      "strokeColor",
      "isDeleted",
      `${word}-el`,
    ]) {
      const response = await list(owner, { search: term, searchContent: "1" });
      expect(response.status).toBe(200);
      expect(response.body.totalCount).toBe(0);
    }
  });

  it("lists name matches and content matches together, with coherent pages", async () => {
    const word = uniqueWord();
    const byName = await createDrawing(owner.user.id, `Named ${word}`, []);
    const byText = await createDrawing(owner.user.id, "Other A", [
      textElement(`inside ${word}`),
    ]);
    const both = await createDrawing(owner.user.id, `Both ${word}`, [
      textElement(`also ${word}`),
    ]);
    await createDrawing(owner.user.id, "Unrelated", [textElement("nothing")]);

    const all = await list(owner, {
      search: word,
      searchContent: "1",
      sortField: "name",
      sortDirection: "asc",
    });
    expect(ids(all)).toEqual([both.id, byName.id, byText.id]);
    expect(all.body.totalCount).toBe(3);
    // The snippet marks the drawings found only through their content.
    expect(
      all.body.drawings.map((drawing: any) => drawing.contentMatch ?? null),
    ).toEqual([null, null, `inside ${word}`]);

    const pageTwo = await list(owner, {
      search: word,
      searchContent: "1",
      sortField: "name",
      sortDirection: "asc",
      limit: "2",
      offset: "2",
    });
    expect(ids(pageTwo)).toEqual([byText.id]);
    expect(pageTwo.body.totalCount).toBe(3);
  });

  it("treats % and _ in the term as plain characters", async () => {
    const word = uniqueWord();
    const percent = await createDrawing(owner.user.id, "Percent", [
      textElement(`${word} 100% done`),
    ]);
    await createDrawing(owner.user.id, "No percent", [
      textElement(`${word} 1000 done`),
    ]);
    const response = await list(owner, {
      search: `${word} 100%`,
      searchContent: "1",
    });
    expect(ids(response)).toEqual([percent.id]);

    const underscore = await createDrawing(owner.user.id, "Underscore", [
      textElement(`${word}_x`),
    ]);
    const underscoreResponse = await list(owner, {
      search: `${word}_`,
      searchContent: "1",
    });
    expect(ids(underscoreResponse)).toEqual([underscore.id]);
  });

  it("finds text with quotes", async () => {
    const word = uniqueWord();
    const drawing = await createDrawing(owner.user.id, "Quoted", [
      textElement(`say "${word}" twice`),
    ]);
    const response = await list(owner, {
      search: `"${word}"`,
      searchContent: "1",
    });
    expect(ids(response)).toEqual([drawing.id]);
  });

  it("ignores the parameter for a one-character term", async () => {
    const response = await list(owner, { search: "q", searchContent: "1" });
    expect(response.status).toBe(200);
    expect(response.body.contentSearchTruncated).toBeUndefined();
  });

  it("never returns another user's drawing", async () => {
    const word = uniqueWord();
    const mine = await createDrawing(owner.user.id, "Mine", [
      textElement(`${word} mine`),
    ]);
    const theirs = await createDrawing(other.user.id, "Theirs", [
      textElement(`${word} theirs`),
    ]);
    const theirCollection = await prisma.collection.create({
      data: { name: "Private", userId: other.user.id },
    });
    const theirsInCollection = await createDrawing(
      other.user.id,
      "Theirs in a collection",
      [textElement(`${word} private collection`)],
      theirCollection.id,
    );

    for (const query of [
      { search: word, searchContent: "1" },
      { search: word, searchContent: "1", includeData: "true" },
      { search: word, searchContent: "1", collectionId: "null" },
      { search: word, searchContent: "1", collectionId: "trash" },
    ]) {
      const response = await list(owner, query);
      expect(response.status).toBe(200);
      const found = ids(response);
      expect(found).not.toContain(theirs.id);
      expect(found).not.toContain(theirsInCollection.id);
      expect(JSON.stringify(response.body)).not.toContain("theirs");
      expect(JSON.stringify(response.body)).not.toContain("private collection");
    }
    const all = await list(owner, { search: word, searchContent: "1" });
    expect(ids(all)).toEqual([mine.id]);

    // A collection that is not shared with the user stays a 404.
    const denied = await list(owner, {
      search: word,
      searchContent: "1",
      collectionId: theirCollection.id,
    });
    expect(denied.status).toBe(404);

    // Nothing was shared, so "Shared with me" is empty too.
    const shared = await list(
      owner,
      { search: word, searchContent: "1" },
      "/drawings/shared",
    );
    expect(shared.status).toBe(200);
    expect(shared.body.totalCount).toBe(0);
    expect(shared.body.drawings).toEqual([]);
  });

  it("searches a shared collection only inside that collection", async () => {
    const word = uniqueWord();
    const sharedCollection = await prisma.collection.create({
      data: { name: "Shared", userId: other.user.id },
    });
    await prisma.collectionShare.create({
      data: {
        collectionId: sharedCollection.id,
        granteeUserId: owner.user.id,
        role: "view",
        createdByUserId: other.user.id,
      },
    });
    const inShared = await createDrawing(
      other.user.id,
      "In shared",
      [textElement(`${word} shared`)],
      sharedCollection.id,
    );
    const outside = await createDrawing(other.user.id, "Outside", [
      textElement(`${word} outside`),
    ]);

    const inCollection = await list(owner, {
      search: word,
      searchContent: "1",
      collectionId: sharedCollection.id,
    });
    expect(ids(inCollection)).toEqual([inShared.id]);

    // "All drawings" lists the user's own, as it does without the parameter.
    const everywhere = await list(owner, { search: word, searchContent: "1" });
    expect(ids(everywhere)).toEqual([]);
    expect(ids(everywhere)).not.toContain(outside.id);
  });

  it("searches drawings shared with the user, and only those", async () => {
    const word = uniqueWord();
    const sharedDrawing = await createDrawing(other.user.id, "Shared one", [
      textElement(`${word} for you`),
    ]);
    const hidden = await createDrawing(other.user.id, "Hidden one", [
      textElement(`${word} hidden`),
    ]);
    const notShared = await createDrawing(other.user.id, "Not shared", [
      textElement(`${word} not yours`),
    ]);
    await prisma.drawingPermission.create({
      data: {
        drawingId: sharedDrawing.id,
        granteeUserId: owner.user.id,
        permission: "view",
        createdByUserId: other.user.id,
      },
    });
    await prisma.drawingPermission.create({
      data: {
        drawingId: hidden.id,
        granteeUserId: owner.user.id,
        permission: "view",
        hidden: true,
        createdByUserId: other.user.id,
      },
    });

    const byName = await list(owner, { search: word }, "/drawings/shared");
    expect(byName.body.totalCount).toBe(0);
    expect(byName.body.contentSearchTruncated).toBeUndefined();

    const byContent = await list(
      owner,
      { search: word, searchContent: "1" },
      "/drawings/shared",
    );
    expect(byContent.status).toBe(200);
    expect(ids(byContent)).toEqual([sharedDrawing.id]);
    expect(ids(byContent)).not.toContain(notShared.id);
    expect(byContent.body.totalCount).toBe(1);
    expect(byContent.body.contentSearchTruncated).toBe(false);
    expect(byContent.body.drawings[0].contentMatch).toBe(`${word} for you`);
    expect(byContent.body.drawings[0].accessLevel).toBe("view");

    // The user's own list does not gain the shared drawing.
    const own = await list(owner, { search: word, searchContent: "1" });
    expect(ids(own)).toEqual([]);
  });

  it("flags the result when more candidates exist than it parses", async () => {
    const word = uniqueWord();
    const total = CONTENT_SEARCH_MAX_CANDIDATES + 5;
    const elements = JSON.stringify([textElement(`bulk ${word}`)]);
    const start = Date.now() - total * 1000;
    await prisma.drawing.createMany({
      data: Array.from({ length: total }, (_, i) => ({
        id: `${word}-${i}`,
        name: `Bulk ${i}`,
        elements,
        appState: "{}",
        files: "{}",
        userId: owner.user.id,
        // Higher index is newer.
        updatedAt: new Date(start + i * 1000),
      })),
    });

    const response = await list(owner, {
      search: word,
      searchContent: "1",
      limit: "10",
    });
    expect(response.status).toBe(200);
    expect(response.body.contentSearchTruncated).toBe(true);
    // The count is of what was verified: the newest candidates up to the cap.
    expect(response.body.totalCount).toBe(CONTENT_SEARCH_MAX_CANDIDATES);
    expect(response.body.drawings).toHaveLength(10);
    expect(ids(response)[0]).toBe(`${word}-${total - 1}`);

    const oldest = await list(owner, {
      search: word,
      searchContent: "1",
      limit: "10",
      sortField: "updatedAt",
      sortDirection: "asc",
    });
    // The five oldest were never parsed.
    expect(ids(oldest)[0]).toBe(`${word}-5`);
    await prisma.drawing.deleteMany({
      where: { id: { startsWith: `${word}-` } },
    });
  });
});

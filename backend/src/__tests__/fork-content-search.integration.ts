import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../generated/client";
import {
  buildContentSnippet,
  contentPrefilterFragment,
  CONTENT_SEARCH_MAX_BYTES,
  CONTENT_SEARCH_MAX_CANDIDATES,
  CONTENT_SNIPPET_MAX,
  findContentMatch,
  resolveContentSearchTerm,
  scanContentMatches,
} from "../routes/dashboard/drawingContentSearch";
import {
  CONTENT_SEARCH_RATE_LIMIT_MAX,
  CONTENT_SEARCH_RATE_LIMITED_CODE,
  contentSearchRateLimiter,
  contentSearchRateLimitKey,
  createContentSearchRateLimiter,
} from "../routes/dashboard/contentSearchRateLimit";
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

  it("refuses a term with fewer than two searchable characters", () => {
    for (const term of ["__", "%%", "_%", "a%", "\\_\\", "% _", "_ñ_"]) {
      expect(resolveContentSearchTerm("1", term)).toBeNull();
    }
    expect(resolveContentSearchTerm("1", "a_b")).toBe("a_b");
    expect(resolveContentSearchTerm("1", "ñú")).toBe("ñú");
    expect(resolveContentSearchTerm("1", "id")).toBe("id");
  });

  it("keeps LIKE wildcards and backslashes out of the prefilter", () => {
    expect(contentPrefilterFragment("budget")).toBe("budget");
    expect(contentPrefilterFragment("100% done")).toBe("done");
    expect(contentPrefilterFragment("snake_case_name")).toBe("snake");
    expect(contentPrefilterFragment('say "hi"')).toBe("say");
    expect(contentPrefilterFragment("back\\slash")).toBe("slash");
    expect(contentPrefilterFragment("%_")).toBe("");
  });

  it("prefilters on a piece that is stored exactly as typed", () => {
    // A space in the term may be a line break in the drawing.
    expect(contentPrefilterFragment("quarterly budget")).toBe("quarterly");
    expect(contentPrefilterFragment("tab\tseparated")).toBe("separated");
    // SQLite's LIKE folds case for ASCII only: non-ASCII letters are left out.
    expect(contentPrefilterFragment("Ñandú grande")).toBe("grande");
    expect(contentPrefilterFragment("café")).toBe("caf");
    expect(contentPrefilterFragment("ÉCOLE")).toBe("COLE");
    // Nothing of two characters or more: no restriction, the caps still apply.
    expect(contentPrefilterFragment("ñú")).toBe("");
    expect(contentPrefilterFragment("日本語")).toBe("");
    expect(contentPrefilterFragment("a b c")).toBe("");
  });

  it("matches text that is split over lines", () => {
    const json = JSON.stringify([
      textElement("quarterly\nbudget   review", { originalText: "" }),
      frameElement("Road\tmap\r\n2027"),
    ]);
    expect(findContentMatch(json, "quarterly budget")).toBe(
      "quarterly budget review",
    );
    expect(findContentMatch(json, "budget\nreview")).toBe(
      "quarterly budget review",
    );
    expect(findContentMatch(json, "  budget    review ")).toBe(
      "quarterly budget review",
    );
    expect(findContentMatch(json, "road map 2027")).toBe("Road map 2027");
    expect(findContentMatch(json, "quarterlybudget")).toBeNull();
  });

  it("ignores case and composition for every script", () => {
    const json = JSON.stringify([
      textElement("ÑANDÚ Grande"),
      textElement("Straße ΑΘΉΝΑ"),
      // "é" stored decomposed: e + combining acute accent.
      frameElement("Cafe\u0301 menu"),
    ]);
    expect(findContentMatch(json, "ñandú")).toBe("ÑANDÚ Grande");
    expect(findContentMatch(json, "αθήνα")).toBe("Straße ΑΘΉΝΑ");
    expect(findContentMatch(json, "STRASSE")).toBeNull();
    expect(findContentMatch(json, "caf\u00e9 MENU")).toBe("Caf\u00e9 menu");
    expect(findContentMatch(json, "CAFE\u0301")).toBe("Caf\u00e9 menu");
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

  it("stops at the byte cap and says so", async () => {
    const hit = JSON.stringify([textElement("hit")]);
    const size = Buffer.byteLength(hit);
    const all = ["d0", "d1", "d2", "d3", "d4"];
    const result = await scanContentMatches({
      term: "hit",
      // Room for two documents and a half.
      maxBytes: Math.floor(size * 2.5),
      listCandidateIds: async (take) => all.slice(0, take),
      loadElements: async (ids) => ids.map((id) => ({ id, elements: hit })),
    });
    expect(result.truncated).toBe(true);
    expect([...result.matches.keys()]).toEqual(["d0", "d1"]);

    const exact = await scanContentMatches({
      term: "hit",
      maxBytes: size * all.length,
      listCandidateIds: async (take) => all.slice(0, take),
      loadElements: async (ids) => ids.map((id) => ({ id, elements: hit })),
    });
    expect(exact.truncated).toBe(false);
    expect(exact.matches.size).toBe(all.length);
    expect(CONTENT_SEARCH_MAX_BYTES).toBe(4 * 1024 * 1024);
  });

  it("skips a document larger than the whole budget and goes on", async () => {
    const small = JSON.stringify([textElement("hit")]);
    const huge = JSON.stringify([textElement(`hit ${"x".repeat(5000)}`)]);
    const result = await scanContentMatches({
      term: "hit",
      maxBytes: 1000,
      listCandidateIds: async () => ["big", "after"],
      // The database need not answer in the order asked.
      loadElements: async () => [
        { id: "after", elements: small },
        { id: "big", elements: huge },
      ],
    });
    expect(result.truncated).toBe(true);
    expect([...result.matches.keys()]).toEqual(["after"]);
  });

  it("gives the event loop back while it scans", async () => {
    const ids = Array.from({ length: 45 }, (_, i) => `d${i}`);
    const hit = JSON.stringify([textElement("hit")]);
    let otherWork = 0;
    let finished = false;
    // Stands for other requests: it only runs when the scan yields.
    const tick = () => {
      if (finished) return;
      otherWork += 1;
      setImmediate(tick);
    };
    setImmediate(tick);
    const result = await scanContentMatches({
      term: "hit",
      listCandidateIds: async () => ids,
      // Resolved promises only: without a yield nothing else would run.
      loadElements: async (batch) => batch.map((id) => ({ id, elements: hit })),
    });
    finished = true;
    expect(result.matches.size).toBe(ids.length);
    // One yield every ten documents.
    expect(otherWork).toBeGreaterThanOrEqual(4);
  });
});

describe("content search rate limit", () => {
  const fakeResponse = () => {
    const response: any = {
      statusCode: 200,
      body: undefined as unknown,
      headers: {} as Record<string, unknown>,
      headersSent: false,
      writableEnded: false,
      setHeader(name: string, value: unknown) {
        response.headers[name.toLowerCase()] = value;
        return response;
      },
      getHeader: (name: string) => response.headers[name.toLowerCase()],
      status(code: number) {
        response.statusCode = code;
        return response;
      },
      send(body: unknown) {
        response.body = body;
        response.headersSent = true;
        response.writableEnded = true;
        return response;
      },
      json(body: unknown) {
        return response.send(body);
      },
      on: () => response,
      once: () => response,
    };
    return response;
  };
  const fakeRequest = (user: unknown, ip = "10.0.0.1"): any => ({
    user,
    ip,
    socket: { remoteAddress: ip },
    headers: {},
    method: "GET",
    app: { get: () => false },
  });

  it("keys by user, or by address when authentication is off", () => {
    expect(
      contentSearchRateLimitKey(
        fakeRequest({ id: "u1", authCredentialType: "session" }),
      ),
    ).toBe("content-search:user:u1");
    expect(
      contentSearchRateLimitKey(
        fakeRequest(
          { id: "boot", authCredentialType: "bootstrap" },
          "10.1.2.3",
        ),
      ),
    ).toBe("content-search:ip:10.1.2.3");
    expect(contentSearchRateLimitKey(fakeRequest(undefined, "10.9.9.9"))).toBe(
      "content-search:ip:10.9.9.9",
    );
  });

  it("answers 429 past the limit, for that user only", async () => {
    const limiter = createContentSearchRateLimiter({ max: 3 });
    const alice = { id: "alice", authCredentialType: "session" };
    const bob = { id: "bob", authCredentialType: "session" };
    for (let i = 0; i < 3; i += 1) {
      expect(await limiter.consume(fakeRequest(alice), fakeResponse())).toBe(
        true,
      );
    }
    const refused = fakeResponse();
    expect(await limiter.consume(fakeRequest(alice), refused)).toBe(false);
    expect(refused.statusCode).toBe(429);
    expect(refused.body).toMatchObject({
      error: "Rate limit exceeded",
      code: CONTENT_SEARCH_RATE_LIMITED_CODE,
    });
    expect(typeof refused.body.message).toBe("string");
    // Another user, and the same user from another address, are not affected.
    expect(await limiter.consume(fakeRequest(bob), fakeResponse())).toBe(true);
    expect(
      await limiter.consume(fakeRequest(bob, "10.0.0.2"), fakeResponse()),
    ).toBe(true);
    expect(
      await limiter.consume(fakeRequest(alice, "10.0.0.2"), fakeResponse()),
    ).toBe(false);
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

  // Every test starts with a full search budget.
  beforeEach(async () => {
    for (const session of [owner, other]) {
      await contentSearchRateLimiter.reset(
        `content-search:user:${session.user.id}`,
      );
    }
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

  it("ignores the parameter for a term made of wildcards", async () => {
    await createDrawing(owner.user.id, "Wildcards", [textElement("a__b %%")]);
    for (const path of ["/drawings", "/drawings/shared"]) {
      for (const term of ["__", "%%", "_%"]) {
        const response = await list(
          owner,
          { search: term, searchContent: "1" },
          path,
        );
        expect(response.status).toBe(200);
        expect(response.body.contentSearchTruncated).toBeUndefined();
        expect(
          response.body.drawings.some((drawing: any) => drawing.contentMatch),
        ).toBe(false);
      }
    }
  });

  it("finds text split over lines and text in other scripts", async () => {
    const word = uniqueWord();
    const wrapped = await createDrawing(owner.user.id, "Wrapped", [
      textElement(`${word} quarterly\nbudget`, { originalText: "" }),
    ]);
    const spanish = await createDrawing(owner.user.id, "Spanish", [
      textElement(`${word} ÑANDÚ Área`),
    ]);
    const japanese = await createDrawing(owner.user.id, "Japanese", [
      textElement("設計レビュー"),
    ]);

    const lines = await list(owner, {
      search: `${word} quarterly budget`,
      searchContent: "1",
    });
    expect(ids(lines)).toEqual([wrapped.id]);
    expect(lines.body.drawings[0].contentMatch).toBe(
      `${word} quarterly budget`,
    );

    // Lower case, where SQLite's own LIKE would not match "Ñ" or "Ú".
    const accents = await list(owner, {
      search: `${word} ñandú área`,
      searchContent: "1",
    });
    expect(ids(accents)).toEqual([spanish.id]);
    const accentsOnly = await list(owner, {
      search: "ñandú",
      searchContent: "1",
    });
    expect(ids(accentsOnly)).toContain(spanish.id);

    // No ASCII piece at all: found without the prefilter.
    const kanji = await list(owner, { search: "設計", searchContent: "1" });
    expect(ids(kanji)).toContain(japanese.id);
    await prisma.drawing.deleteMany({
      where: { id: { in: [wrapped.id, spanish.id, japanese.id] } },
    });
  });

  it("limits how often a user can search inside drawings", async () => {
    const word = uniqueWord();
    const drawing = await createDrawing(owner.user.id, `Named ${word}`, [
      textElement(`inside ${word}`),
    ]);
    // Each request has its own term, so none is answered from the cache.
    for (let i = 0; i < CONTENT_SEARCH_RATE_LIMIT_MAX; i += 1) {
      const response = await list(owner, {
        search: `${word}${i}`,
        searchContent: "1",
      });
      expect(response.status).toBe(200);
    }
    const refused = await list(owner, { search: word, searchContent: "1" });
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({
      error: "Rate limit exceeded",
      code: CONTENT_SEARCH_RATE_LIMITED_CODE,
    });
    const refusedShared = await list(
      owner,
      { search: word, searchContent: "1" },
      "/drawings/shared",
    );
    expect(refusedShared.status).toBe(429);

    // The same search by name still works, and so do other users.
    const byName = await list(owner, { search: word });
    expect(byName.status).toBe(200);
    expect(ids(byName)).toEqual([drawing.id]);
    const ignored = await list(owner, { search: "__", searchContent: "1" });
    expect(ignored.status).toBe(200);
    const otherUser = await list(other, { search: word, searchContent: "1" });
    expect(otherUser.status).toBe(200);
  });

  it("does not count a search answered from the cache", async () => {
    const word = uniqueWord();
    await createDrawing(owner.user.id, "Cached", [textElement(word)]);
    for (let i = 0; i < CONTENT_SEARCH_RATE_LIMIT_MAX + 5; i += 1) {
      const response = await list(owner, { search: word, searchContent: "1" });
      expect(response.status).toBe(200);
      expect(response.body.totalCount).toBe(1);
    }
  });

  it("flags the result when the candidates exceed the byte cap", async () => {
    const word = uniqueWord();
    // Six documents of about 1 MB: the cap of 4 MB leaves room for three.
    // (the text is stored twice, as `text` and `originalText`).
    const padding = "lorem ipsum ".repeat(45_000);
    const start = Date.now() - 60_000;
    for (let i = 0; i < 6; i += 1) {
      await prisma.drawing.create({
        data: {
          id: `${word}-${i}`,
          name: `Large ${i}`,
          elements: JSON.stringify([
            textElement(padding),
            textElement(`large ${word}`),
          ]),
          appState: "{}",
          files: "{}",
          userId: owner.user.id,
          // Higher index is newer.
          updatedAt: new Date(start + i * 1000),
        },
      });
    }
    const response = await list(owner, { search: word, searchContent: "1" });
    expect(response.status).toBe(200);
    expect(response.body.contentSearchTruncated).toBe(true);
    expect(ids(response)).toEqual([`${word}-5`, `${word}-4`, `${word}-3`]);
    await prisma.drawing.deleteMany({
      where: { id: { startsWith: `${word}-` } },
    });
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

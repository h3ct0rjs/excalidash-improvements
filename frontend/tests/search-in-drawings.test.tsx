import { create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { buildDrawingParams } from "../src/api/drawings";
import { ContentSearchNotes } from "../src/pages/dashboard/ContentMatches";
import { matchesDrawingSearch } from "../src/pages/dashboard/useDashboardData";
import {
  CONTENT_SEARCH_RATE_LIMITED_CODE,
  SEARCH_CONTENT_KEY,
  contentMatchOf,
  isContentSearchRateLimited,
  readStoredSearchContent,
  shouldSearchContent,
  withContentSearchFallback,
} from "../src/pages/dashboard/searchContent";
import type { DrawingSummary } from "../src/types";

// Fork: "Search inside drawings" on the dashboard.

const drawing = (
  id: string,
  name: string,
  contentMatch?: unknown,
): DrawingSummary =>
  ({
    id,
    name,
    collectionId: null,
    createdAt: 0,
    updatedAt: 0,
    version: 1,
    ...(contentMatch === undefined ? {} : { contentMatch }),
  }) as DrawingSummary;

describe("shouldSearchContent", () => {
  it("needs the toggle and a term of 2 to 100 characters", () => {
    expect(shouldSearchContent(true, "bu")).toBe(true);
    expect(shouldSearchContent(false, "budget")).toBe(false);
    expect(shouldSearchContent(true, "")).toBe(false);
    expect(shouldSearchContent(true, " b ")).toBe(false);
    expect(shouldSearchContent(true, "b".repeat(100))).toBe(true);
    expect(shouldSearchContent(true, "b".repeat(101))).toBe(false);
  });
});

describe("buildDrawingParams", () => {
  it("leaves the request as it was unless the option is on", () => {
    expect(buildDrawingParams("budget", undefined, { limit: 24 })).toEqual({
      search: "budget",
      limit: 24,
    });
    expect(
      buildDrawingParams("budget", null, { searchContent: false }),
    ).toEqual({ search: "budget", collectionId: "null" });
  });

  it("sends searchContent only with a term of two characters or more", () => {
    expect(
      buildDrawingParams("budget", undefined, { searchContent: true }),
    ).toEqual({ search: "budget", searchContent: 1 });
    expect(buildDrawingParams("b", undefined, { searchContent: true })).toEqual(
      { search: "b" },
    );
    expect(buildDrawingParams("", undefined, { searchContent: true })).toEqual(
      {},
    );
    expect(
      buildDrawingParams(undefined, "c1", { searchContent: true }),
    ).toEqual({ collectionId: "c1" });
  });
});

describe("readStoredSearchContent", () => {
  it("is on only when stored as true", () => {
    const store = (value: string | null) => ({
      getItem: vi.fn(() => value),
    });
    const on = store("true");
    expect(readStoredSearchContent(on)).toBe(true);
    expect(on.getItem).toHaveBeenCalledWith(SEARCH_CONTENT_KEY);
    expect(SEARCH_CONTENT_KEY).toBe("excalidash-dashboard-search-content");
    expect(readStoredSearchContent(store("false"))).toBe(false);
    expect(readStoredSearchContent(store(null))).toBe(false);
    expect(readStoredSearchContent(undefined)).toBe(false);
  });

  it("is off when the store cannot be read", () => {
    expect(
      readStoredSearchContent({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toBe(false);
  });
});

describe("content matches", () => {
  it("reads the snippet only when it is a non-empty string", () => {
    expect(contentMatchOf(drawing("a", "A", "quarterly budget"))).toBe(
      "quarterly budget",
    );
    expect(contentMatchOf(drawing("a", "A"))).toBeUndefined();
    expect(contentMatchOf(drawing("a", "A", ""))).toBeUndefined();
    expect(contentMatchOf(drawing("a", "A", 3))).toBeUndefined();
  });

  it("keeps content matches through the local filter only when asked", () => {
    const byContent = drawing("b", "Plan", "Quarterly  Budget");
    expect(matchesDrawingSearch(byContent, "budget")).toBe(false);
    expect(matchesDrawingSearch(byContent, "budget", true)).toBe(true);
    expect(matchesDrawingSearch(byContent, "quarterly budget", true)).toBe(
      true,
    );
    // Typed past what the snippet shows: wait for the server.
    expect(matchesDrawingSearch(byContent, "budgets", true)).toBe(false);
    expect(matchesDrawingSearch(byContent, "plan", true)).toBe(true);
    expect(matchesDrawingSearch(byContent, "", true)).toBe(true);
    expect(matchesDrawingSearch(drawing("a", "Budget"), "budget")).toBe(true);
  });
});

describe("content search rate limit", () => {
  const limited = {
    response: {
      status: 429,
      data: {
        error: "Rate limit exceeded",
        code: CONTENT_SEARCH_RATE_LIMITED_CODE,
      },
    },
  };

  it("recognises only the server's own answer", () => {
    expect(isContentSearchRateLimited(limited)).toBe(true);
    // The general rate limit, and anything else, stays an error.
    expect(
      isContentSearchRateLimited({
        response: { status: 429, data: { error: "Rate limit exceeded" } },
      }),
    ).toBe(false);
    expect(
      isContentSearchRateLimited({
        response: { status: 500, data: limited.response.data },
      }),
    ).toBe(false);
    expect(
      isContentSearchRateLimited({ response: { status: 429, data: "slow" } }),
    ).toBe(false);
    expect(isContentSearchRateLimited(new Error("network"))).toBe(false);
    expect(isContentSearchRateLimited(null)).toBe(false);
  });

  it("asks once, inside drawings, when the server allows it", async () => {
    const request = vi.fn(async (inside: boolean) => (inside ? "in" : "name"));
    const onPaused = vi.fn();
    expect(await withContentSearchFallback(true, request, onPaused)).toBe("in");
    expect(request.mock.calls).toEqual([[true]]);
    expect(onPaused).not.toHaveBeenCalled();
  });

  it("falls back to the name matches when the search is paused", async () => {
    const request = vi.fn(async (inside: boolean) => {
      if (inside) throw limited;
      return "name";
    });
    const onPaused = vi.fn();
    expect(await withContentSearchFallback(true, request, onPaused)).toBe(
      "name",
    );
    expect(request.mock.calls).toEqual([[true], [false]]);
    expect(onPaused).toHaveBeenCalledTimes(1);
  });

  it("passes every other failure on", async () => {
    const failure = { response: { status: 500 } };
    const request = vi.fn(async () => {
      throw failure;
    });
    const onPaused = vi.fn();
    await expect(
      withContentSearchFallback(true, request, onPaused),
    ).rejects.toBe(failure);
    expect(request).toHaveBeenCalledTimes(1);
    expect(onPaused).not.toHaveBeenCalled();
  });

  it("does not ask inside drawings when the option is off", async () => {
    const request = vi.fn(async (inside: boolean) => inside);
    expect(await withContentSearchFallback(false, request, vi.fn())).toBe(
      false,
    );
    expect(request.mock.calls).toEqual([[false]]);
  });
});

describe("ContentSearchNotes", () => {
  const find = (renderer: ReturnType<typeof create>, testId: string) =>
    renderer.root.findAllByProps({ "data-testid": testId });

  it("renders nothing when the search was complete", () => {
    const renderer = create(
      <ContentSearchNotes truncated={false} paused={false} />,
    );
    expect(renderer.toJSON()).toBeNull();
  });

  it("says when the server could not check every drawing", () => {
    const renderer = create(<ContentSearchNotes truncated paused={false} />);
    expect(find(renderer, "content-matches-truncated")).toHaveLength(1);
    expect(find(renderer, "content-search-paused")).toHaveLength(0);
  });

  it("says when searching inside drawings is paused", () => {
    const renderer = create(<ContentSearchNotes truncated={false} paused />);
    const [note] = find(renderer, "content-search-paused");
    expect(note.children.join("")).toContain(
      "Searching inside drawings is paused for a moment",
    );
    expect(find(renderer, "content-matches-truncated")).toHaveLength(0);
  });
});

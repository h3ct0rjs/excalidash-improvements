import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { buildDrawingParams } from "../src/api/drawings";
import { ContentMatches } from "../src/pages/dashboard/ContentMatches";
import { matchesDrawingSearch } from "../src/pages/dashboard/useDashboardData";
import {
  SEARCH_CONTENT_KEY,
  contentMatchEntries,
  contentMatchOf,
  readStoredSearchContent,
  shouldSearchContent,
  splitSnippet,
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

  it("lists the drawings found by content, in list order", () => {
    expect(
      contentMatchEntries([
        drawing("a", "By name"),
        drawing("b", "Plan", "quarterly budget"),
        drawing("c", "Notes", "budget review"),
      ]),
    ).toEqual([
      { id: "b", name: "Plan", snippet: "quarterly budget" },
      { id: "c", name: "Notes", snippet: "budget review" },
    ]);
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

describe("splitSnippet", () => {
  it("marks every occurrence, ignoring case", () => {
    expect(splitSnippet("Budget and budget", "budget")).toEqual([
      { text: "Budget", match: true },
      { text: " and ", match: false },
      { text: "budget", match: true },
    ]);
  });

  it("returns the snippet plain when the term is not in it", () => {
    expect(splitSnippet("…quarterly plan…", "budget")).toEqual([
      { text: "…quarterly plan…", match: false },
    ]);
    expect(splitSnippet("plan", " ")).toEqual([{ text: "plan", match: false }]);
    expect(splitSnippet("", "budget")).toEqual([]);
  });

  it("never loses text", () => {
    const snippet = "İstanbul budget İ";
    expect(
      splitSnippet(snippet, "budget")
        .map((part) => part.text)
        .join(""),
    ).toBe(snippet);
  });
});

describe("ContentMatches", () => {
  const entries = [{ id: "b", name: "Plan", snippet: "quarterly budget" }];

  it("renders nothing without matches", () => {
    const renderer = create(
      <ContentMatches
        entries={[]}
        term="budget"
        truncated={false}
        onOpen={() => {}}
      />,
    );
    expect(renderer.toJSON()).toBeNull();
  });

  it("lists the matches and opens the one clicked", () => {
    const onOpen = vi.fn();
    const renderer = create(
      <ContentMatches
        entries={entries}
        term="budget"
        truncated={false}
        onOpen={onOpen}
      />,
    );
    const row = renderer.root.findByProps({
      "data-testid": "content-match-b",
    });
    expect(row.findByType("mark").children).toEqual(["budget"]);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "content-matches-truncated",
      }),
    ).toHaveLength(0);
    act(() => row.props.onClick());
    expect(onOpen).toHaveBeenCalledWith(entries[0]);
  });

  it("says when the server could not check every drawing", () => {
    const renderer = create(
      <ContentMatches entries={[]} term="budget" truncated onOpen={() => {}} />,
    );
    expect(
      renderer.root.findByProps({ "data-testid": "content-matches-truncated" }),
    ).toBeTruthy();
  });
});

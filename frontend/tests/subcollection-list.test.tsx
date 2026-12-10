import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import {
  fetchCollectionWithSubcollections,
  mergeLocalDrawingChanges,
} from "../src/pages/dashboard/useDashboardData";
import type { DrawingSummary } from "../src/types";

// Fork: "Include subcollections": cancelling the listing, the content-search
// fallback over several requests, and local changes merged into the list.

vi.mock("../src/api", () => ({
  getDrawings: vi.fn(),
  isAxiosError: (error: { isAxiosError?: boolean }) =>
    error?.isAxiosError === true,
}));

const drawing = (
  id: string,
  collectionId: string | null,
  extra: Partial<DrawingSummary> = {},
): DrawingSummary => ({
  id,
  name: id.toUpperCase(),
  collectionId,
  createdAt: 0,
  updatedAt: 0,
  version: 1,
  ...extra,
});

const getDrawings = vi.mocked(
  api.getDrawings as unknown as (
    search: string | undefined,
    collectionId: string | null | undefined,
    options: { signal?: AbortSignal; searchContent?: boolean },
  ) => Promise<{
    drawings: DrawingSummary[];
    totalCount: number;
    contentSearchTruncated?: boolean;
  }>,
);

const sort = { sortField: "name", sortDirection: "asc" } as const;

beforeEach(() => {
  getDrawings.mockReset();
});

describe("fetchCollectionWithSubcollections", () => {
  it("passes the signal to every request", async () => {
    getDrawings.mockImplementation(async (_search, collectionId) => ({
      drawings: [drawing(`in-${collectionId}`, collectionId ?? null)],
      totalCount: 1,
    }));
    const controller = new AbortController();
    const list = await fetchCollectionWithSubcollections("p", ["c1", "c2"], {
      ...sort,
      signal: controller.signal,
    });
    expect(list.map((item) => item.id)).toEqual(["in-c1", "in-c2", "in-p"]);
    expect(getDrawings).toHaveBeenCalledTimes(3);
    for (const call of getDrawings.mock.calls) {
      expect(call[2].signal).toBe(controller.signal);
    }
  });

  it("makes no further request once aborted", async () => {
    const controller = new AbortController();
    getDrawings.mockImplementation(async (_search, collectionId) => {
      // Cancelled while the collection itself is being listed.
      controller.abort();
      return {
        drawings: [drawing("a", collectionId ?? null)],
        totalCount: 1,
      };
    });
    await expect(
      fetchCollectionWithSubcollections("p", ["c1", "c2", "c3"], {
        ...sort,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(getDrawings).toHaveBeenCalledTimes(1);
  });

  it("does not start when it is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchCollectionWithSubcollections("p", ["c1"], {
        ...sort,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(getDrawings).not.toHaveBeenCalled();
  });

  it("stops between the pages of one collection", async () => {
    const controller = new AbortController();
    getDrawings.mockImplementation(async () => {
      controller.abort();
      return { drawings: [drawing("a", "p")], totalCount: 500 };
    });
    await expect(
      fetchCollectionWithSubcollections("p", [], {
        ...sort,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(getDrawings).toHaveBeenCalledTimes(1);
  });

  it("asks by name for the rest once content searches are paused", async () => {
    const limited = {
      isAxiosError: true,
      response: { status: 429, data: { code: "CONTENT_SEARCH_RATE_LIMITED" } },
    };
    getDrawings.mockImplementation(async (_search, collectionId, options) => {
      if (options.searchContent && collectionId === "c1") throw limited;
      return {
        drawings: [drawing(`in-${collectionId}`, collectionId ?? null)],
        totalCount: 1,
      };
    });
    const onContentSearchPaused = vi.fn();
    const list = await fetchCollectionWithSubcollections(
      "p",
      // More than one batch of subcollections.
      ["c1", "c2", "c3", "c4", "c5", "c6"],
      { ...sort, search: "plan", searchContent: true, onContentSearchPaused },
    );
    expect(list).toHaveLength(7);
    expect(onContentSearchPaused).toHaveBeenCalledTimes(1);
    const asked = (collectionId: string) =>
      getDrawings.mock.calls
        .filter((call) => call[1] === collectionId)
        .map((call) => !!call[2].searchContent);
    expect(asked("p")).toEqual([true]);
    // Refused, then asked again by name.
    expect(asked("c1")).toEqual([true, false]);
    // The next batch does not try the content search again.
    expect(asked("c5")).toEqual([false]);
    expect(asked("c6")).toEqual([false]);
  });
});

describe("mergeLocalDrawingChanges", () => {
  const view = {
    collectionId: "p",
    subcollectionIds: ["c1", "c2"],
    sortField: "name",
    sortDirection: "asc",
  } as const;
  const current = [
    drawing("a", "p", { preview: "<svg/>", creatorName: "Ada" }),
    drawing("b", "c1"),
    drawing("c", "c2"),
  ];

  it("renames in place, keeps the card's other fields and the order", () => {
    const next = mergeLocalDrawingChanges(
      current,
      [drawing("a", "p", { name: "Zeta", updatedAt: 50, version: 2 })],
      view,
    );
    expect(next.map((item) => item.name)).toEqual(["B", "C", "Zeta"]);
    expect(next[2]).toEqual({
      ...current[0],
      name: "Zeta",
      updatedAt: 50,
      version: 2,
    });
    // Untouched drawings are the same objects: their cards do not re-render.
    expect(next[0]).toBe(current[1]);
    expect(current[0].name).toBe("A");
  });

  it("keeps a drawing moved to a subcollection, with its new collection", () => {
    const next = mergeLocalDrawingChanges(current, [drawing("a", "c2")], view);
    expect(next.map((item) => [item.id, item.collectionId])).toEqual([
      ["a", "c2"],
      ["b", "c1"],
      ["c", "c2"],
    ]);
  });

  it("drops a drawing moved out, to the trash or to no collection", () => {
    for (const target of ["elsewhere", "trash", null]) {
      const next = mergeLocalDrawingChanges(
        current,
        [drawing("b", target)],
        view,
      );
      expect(next.map((item) => item.id)).toEqual(["a", "c"]);
    }
  });

  it("adds a copy as a summary, in its place", () => {
    const copy = {
      ...drawing("b2", "c1", { name: "B (copy)" }),
      elements: [{ id: "x" }],
      appState: {},
      files: {},
      preview: "<svg/>",
    } as DrawingSummary;
    const next = mergeLocalDrawingChanges(current, [copy], view);
    expect(next.map((item) => item.name)).toEqual(["A", "B", "B (copy)", "C"]);
    expect(Object.keys(next[2]).sort()).toEqual(
      [
        "collectionId",
        "createdAt",
        "id",
        "name",
        "updatedAt",
        "version",
      ].sort(),
    );
    // A copy made somewhere else does not belong in this list.
    expect(
      mergeLocalDrawingChanges(current, [drawing("x", "elsewhere")], view),
    ).toEqual(current);
  });

  it("follows the sort of the list", () => {
    const byDate = { ...view, sortField: "updatedAt", sortDirection: "desc" };
    const next = mergeLocalDrawingChanges(
      [
        drawing("a", "p", { updatedAt: 30 }),
        drawing("b", "c1", { updatedAt: 20 }),
        drawing("c", "c2", { updatedAt: 10 }),
      ],
      [drawing("c", "c2", { updatedAt: 99 })],
      byDate as typeof view,
    );
    expect(next.map((item) => item.id)).toEqual(["c", "a", "b"]);
  });
});

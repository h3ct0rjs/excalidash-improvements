import { describe, expect, it } from "vitest";
import type { Collection } from "../src/types";
import {
  buildCollectionTree,
  collectionAncestorIds,
  collectionSubtreeIds,
  flattenCollectionTree,
} from "../src/utils/collectionTree";

const collection = (
  id: string,
  parentId: string | null = null,
): Collection => ({
  id,
  name: id.toUpperCase(),
  createdAt: 0,
  parentId,
});

const outline = (collections: Collection[]) =>
  flattenCollectionTree(buildCollectionTree(collections)).map(
    (node) => `${"  ".repeat(node.depth)}${node.collection.id}`,
  );

describe("collection tree", () => {
  it("nests children under their parent, keeping sibling order", () => {
    expect(
      outline([
        collection("a"),
        collection("b"),
        collection("a2", "a"),
        collection("a1", "a"),
        collection("a2x", "a2"),
      ]),
    ).toEqual(["a", "  a2", "    a2x", "  a1", "b"]);
  });

  it("treats collections from an older backend as top level", () => {
    const legacy = [
      { id: "a", name: "A", createdAt: 0 },
      { id: "b", name: "B", createdAt: 0 },
    ];
    expect(outline(legacy)).toEqual(["a", "b"]);
  });

  it("shows a collection whose parent is not listed at the top level", () => {
    expect(outline([collection("child", "gone"), collection("a")])).toEqual([
      "child",
      "a",
    ]);
  });

  it("never loses collections caught in a loop", () => {
    const looped = outline([collection("a", "b"), collection("b", "a")]);
    expect([...looped].map((line) => line.trim()).sort()).toEqual(["a", "b"]);
  });

  it("lists a collection's subtree and its ancestors", () => {
    const all = [
      collection("a"),
      collection("b", "a"),
      collection("c", "b"),
      collection("d"),
    ];
    expect([...collectionSubtreeIds(all, "a")].sort()).toEqual(["a", "b", "c"]);
    expect([...collectionSubtreeIds(all, "missing")]).toEqual([]);
    expect(collectionAncestorIds(all, "c")).toEqual(["b", "a"]);
    expect(collectionAncestorIds(all, "d")).toEqual([]);
  });
});

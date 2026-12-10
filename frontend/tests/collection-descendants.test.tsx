import { describe, expect, it } from "vitest";
import type { Collection } from "../src/types";
import { descendantCollectionIds } from "../src/utils/collectionTree";

const collection = (
  id: string,
  parentId: string | null = null,
): Collection => ({
  id,
  name: id.toUpperCase(),
  createdAt: 0,
  parentId,
});

describe("descendantCollectionIds", () => {
  const tree = [
    collection("a"),
    collection("b"),
    collection("a1", "a"),
    collection("a2", "a"),
    collection("a1x", "a1"),
    collection("a1xy", "a1x"),
    collection("b1", "b"),
  ];

  it("lists every level under the collection, nearest first", () => {
    expect(descendantCollectionIds(tree, "a")).toEqual([
      "a1",
      "a2",
      "a1x",
      "a1xy",
    ]);
    expect(descendantCollectionIds(tree, "a1")).toEqual(["a1x", "a1xy"]);
  });

  it("leaves out the collection itself and its siblings", () => {
    const ids = descendantCollectionIds(tree, "a");
    expect(ids).not.toContain("a");
    expect(ids).not.toContain("b");
    expect(ids).not.toContain("b1");
  });

  it("is empty for a leaf, an unknown id and an empty list", () => {
    expect(descendantCollectionIds(tree, "a2")).toEqual([]);
    expect(descendantCollectionIds(tree, "nope")).toEqual([]);
    expect(descendantCollectionIds([], "a")).toEqual([]);
  });

  it("treats collections from an older backend as having no children", () => {
    const legacy = [
      { id: "a", name: "A", createdAt: 0 },
      { id: "b", name: "B", createdAt: 0 },
    ] as Collection[];
    expect(descendantCollectionIds(legacy, "a")).toEqual([]);
  });

  it("ends on a loop and lists each collection once", () => {
    const loop = [
      collection("a", "c"),
      collection("b", "a"),
      collection("c", "b"),
    ];
    expect(descendantCollectionIds(loop, "a")).toEqual(["b", "c"]);
    expect(
      descendantCollectionIds([collection("self", "self")], "self"),
    ).toEqual([]);
  });

  it("does not depend on the order of the list", () => {
    expect(descendantCollectionIds([...tree].reverse(), "a").sort()).toEqual([
      "a1",
      "a1x",
      "a1xy",
      "a2",
    ]);
  });
});

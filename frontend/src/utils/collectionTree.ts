import type { Collection } from "../types";

export interface CollectionTreeNode {
  collection: Collection;
  /** 0 for a top-level collection. */
  depth: number;
  children: CollectionTreeNode[];
}

/**
 * Arranges collections by `parentId`, keeping the given order among siblings.
 * A collection whose parent is not in the list (deleted, or not visible to this
 * user) is shown at the top level instead of being dropped.
 */
export const buildCollectionTree = (
  collections: readonly Collection[],
): CollectionTreeNode[] => {
  const ids = new Set(collections.map((collection) => collection.id));
  const childrenOf = new Map<string | null, Collection[]>();
  for (const collection of collections) {
    const parentId =
      collection.parentId && ids.has(collection.parentId)
        ? collection.parentId
        : null;
    const siblings = childrenOf.get(parentId) ?? [];
    siblings.push(collection);
    childrenOf.set(parentId, siblings);
  }

  const placed = new Set<string>();
  const build = (
    parentId: string | null,
    depth: number,
  ): CollectionTreeNode[] =>
    (childrenOf.get(parentId) ?? [])
      .filter((collection) => !placed.has(collection.id))
      .map((collection) => {
        placed.add(collection.id);
        return {
          collection,
          depth,
          children: build(collection.id, depth + 1),
        };
      });

  const roots = build(null, 0);
  // Anything left is part of a loop, which the server never creates; show it
  // rather than lose it.
  for (const collection of collections) {
    if (placed.has(collection.id)) continue;
    placed.add(collection.id);
    roots.push({ collection, depth: 0, children: build(collection.id, 1) });
  }
  return roots;
};

/** Every node of the tree, parents before their children. */
export const flattenCollectionTree = (
  nodes: readonly CollectionTreeNode[],
): CollectionTreeNode[] =>
  nodes.flatMap((node) => [node, ...flattenCollectionTree(node.children)]);

/** The collection itself and everything nested in it. */
export const collectionSubtreeIds = (
  collections: readonly Collection[],
  id: string,
): Set<string> => {
  const subtree = new Set<string>();
  const start = flattenCollectionTree(buildCollectionTree(collections)).find(
    (node) => node.collection.id === id,
  );
  if (!start) return subtree;
  for (const node of flattenCollectionTree([start])) {
    subtree.add(node.collection.id);
  }
  return subtree;
};

/** Ids of the collections above `id`, nearest first. */
export const collectionAncestorIds = (
  collections: readonly Collection[],
  id: string,
): string[] => {
  const byId = new Map(collections.map((c) => [c.id, c]));
  const ancestors: string[] = [];
  const seen = new Set<string>([id]);
  for (let current = byId.get(id)?.parentId; current;) {
    if (seen.has(current) || !byId.has(current)) break;
    seen.add(current);
    ancestors.push(current);
    current = byId.get(current)?.parentId;
  }
  return ancestors;
};

/**
 * Fork: ids of every collection nested in `id`, nearest level first. `id`
 * itself is never included, and a loop in the data cannot make this run
 * forever or list a collection twice.
 */
export const descendantCollectionIds = (
  collections: readonly Collection[],
  id: string,
): string[] => {
  const childrenOf = new Map<string, string[]>();
  for (const collection of collections) {
    if (!collection.parentId) continue;
    const siblings = childrenOf.get(collection.parentId) ?? [];
    siblings.push(collection.id);
    childrenOf.set(collection.parentId, siblings);
  }
  const seen = new Set<string>([id]);
  const descendants: string[] = [];
  for (let level = [id]; level.length > 0;) {
    const next: string[] = [];
    for (const parentId of level) {
      for (const childId of childrenOf.get(parentId) ?? []) {
        if (seen.has(childId)) continue;
        seen.add(childId);
        descendants.push(childId);
        next.push(childId);
      }
    }
    level = next;
  }
  return descendants;
};

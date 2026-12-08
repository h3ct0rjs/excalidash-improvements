/** Deepest chain of collections allowed, counting the top-level one as 1. */
export const MAX_COLLECTION_DEPTH = 6;

export type CollectionNode = { id: string; parentId: string | null };

/** Why a collection cannot go under a given parent. */
export type ParentProblem = "not_found" | "cycle" | "too_deep";

const indexById = (nodes: readonly CollectionNode[]) =>
  new Map(nodes.map((node) => [node.id, node]));

/** Levels from the top down to `id`, 1 for a top-level collection. */
const depthOf = (
  id: string | null,
  byId: ReadonlyMap<string, CollectionNode>,
): number => {
  let depth = 0;
  const seen = new Set<string>();
  for (let current = id; current && !seen.has(current);) {
    seen.add(current);
    depth++;
    current = byId.get(current)?.parentId ?? null;
  }
  return depth;
};

/** Levels below `id`, itself included: 1 for a collection without children. */
const heightOf = (id: string, nodes: readonly CollectionNode[]): number => {
  const childrenOf = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const siblings = childrenOf.get(node.parentId) ?? [];
    siblings.push(node.id);
    childrenOf.set(node.parentId, siblings);
  }
  const seen = new Set<string>();
  const visit = (current: string): number => {
    if (seen.has(current)) return 0;
    seen.add(current);
    const children = childrenOf.get(current) ?? [];
    return 1 + Math.max(0, ...children.map(visit));
  };
  return visit(id);
};

/**
 * Why `parentId` cannot become the parent of `movingId` (null when the
 * collection is being created), given every collection the user owns. Null
 * when it can.
 */
export const checkParent = (
  nodes: readonly CollectionNode[],
  movingId: string | null,
  parentId: string | null,
): ParentProblem | null => {
  if (parentId === null) return null;
  const byId = indexById(nodes);
  if (!byId.has(parentId)) return "not_found";

  if (movingId) {
    const seen = new Set<string>();
    for (let current: string | null = parentId; current;) {
      if (current === movingId) return "cycle";
      if (seen.has(current)) break;
      seen.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }

  const moved = movingId ? heightOf(movingId, nodes) : 1;
  if (depthOf(parentId, byId) + moved > MAX_COLLECTION_DEPTH) {
    return "too_deep";
  }
  return null;
};

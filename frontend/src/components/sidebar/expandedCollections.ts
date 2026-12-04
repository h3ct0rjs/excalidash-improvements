const STORAGE_KEY = "excalidash-sidebar-expanded";

/** Collections left open in the sidebar tree, kept across reloads. */
export const readExpandedCollections = (): Set<string> => {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]",
    );
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
};

export const writeExpandedCollections = (ids: ReadonlySet<string>): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage can be unavailable (private mode, quota); the tree still works.
  }
};

import type { Collection } from "../types";

// Fork: drawing templates. A template is any drawing kept in the user's own
// top-level collection called "Templates"; nothing is stored on the server
// beyond that collection.

export const TEMPLATES_COLLECTION_NAME = "Templates";

/** How many templates the new-drawing menu lists. */
export const MAX_TEMPLATES = 50;

export const findTemplatesCollection = (
  collections: Collection[],
): Collection | undefined =>
  collections
    .filter(
      (collection) =>
        collection.id !== "trash" &&
        collection.isOwner !== false &&
        !collection.parentId &&
        collection.name.trim().toLowerCase() ===
          TEMPLATES_COLLECTION_NAME.toLowerCase(),
    )
    // Two collections can share the name; the oldest one is the templates one.
    .sort((a, b) => a.createdAt - b.createdAt)[0];

/**
 * Where a drawing made from a template goes: the collection on screen, except
 * the templates collection itself, which would turn the copy into a template.
 */
export const templateTargetCollectionId = (
  selectedCollectionId: string | null | undefined,
  templatesCollectionId: string,
): string | null =>
  !selectedCollectionId || selectedCollectionId === templatesCollectionId
    ? null
    : selectedCollectionId;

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

/** The collection a `/collections?id=…` dashboard URL has on screen, if any. */
export const collectionIdFromLocation = (
  pathname: string,
  search: string,
): string | null =>
  pathname === "/collections" ? new URLSearchParams(search).get("id") : null;

/**
 * Where a drawing made from a template outside the dashboard goes. Only a
 * collection the user can add drawings to counts; anything else on screen
 * (All Drawings, Unorganized, Shared with me, Trash, a view-only collection)
 * leaves the copy unorganized.
 */
export const templateTargetFromScreen = (
  screenCollectionId: string | null,
  collections: Collection[],
  templatesCollectionId: string,
): string | null => {
  const onScreen = collections.find(
    (collection) =>
      collection.id === screenCollectionId && collection.id !== "trash",
  );
  if (!onScreen) return null;
  if (onScreen.isOwner === false && onScreen.sharedRole !== "edit") return null;
  return templateTargetCollectionId(onScreen.id, templatesCollectionId);
};

/**
 * Makes a drawing from a template: a duplicate renamed to the template's name
 * and moved to `collectionId`. The API calls are passed in so this module
 * stays free of the network layer.
 */
export const createDrawingFromTemplate = async <T extends { id: string }>(
  calls: {
    duplicateDrawing: (id: string) => Promise<{ id: string }>;
    updateDrawing: (
      id: string,
      data: { name: string; collectionId: string | null },
    ) => Promise<T>;
  },
  template: { id: string; name: string },
  collectionId: string | null,
): Promise<T> => {
  const copy = await calls.duplicateDrawing(template.id);
  return calls.updateDrawing(copy.id, { name: template.name, collectionId });
};

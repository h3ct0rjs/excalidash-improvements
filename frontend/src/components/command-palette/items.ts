import type { Collection, DrawingSummary } from "../../types";

export type PaletteItem =
  | { kind: "drawing"; id: string; label: string; detail?: string }
  | { kind: "collection"; id: string; label: string }
  | { kind: "action"; id: PaletteActionId; label: string };

export type PaletteActionId =
  "new-drawing" | "all-drawings" | "shared" | "trash" | "settings" | "profile";

export type PaletteSection = {
  id: "actions" | "drawings" | "collections";
  items: PaletteItem[];
};

const MAX_COLLECTIONS = 8;

const matches = (label: string, term: string) =>
  label.toLowerCase().includes(term);

/**
 * Sections shown for a query. Drawings come already filtered from the server;
 * collections and actions are filtered here. With no query, actions go last so
 * recent drawings are one Enter away.
 */
export const buildPaletteSections = ({
  query,
  drawings,
  collections,
  actions,
}: {
  query: string;
  drawings: DrawingSummary[];
  collections: Collection[];
  actions: { id: PaletteActionId; label: string }[];
}): PaletteSection[] => {
  const term = query.trim().toLowerCase();
  const collectionNames = new Map(collections.map((c) => [c.id, c.name]));
  const drawingItems: PaletteItem[] = drawings.map((drawing) => ({
    kind: "drawing",
    id: drawing.id,
    label: drawing.name,
    detail: drawing.collectionId
      ? collectionNames.get(drawing.collectionId)
      : undefined,
  }));
  const collectionItems: PaletteItem[] = collections
    .filter((c) => c.id !== "trash" && c.name !== "Trash")
    .filter((c) => !term || matches(c.name, term))
    .slice(0, MAX_COLLECTIONS)
    .map((c) => ({ kind: "collection", id: c.id, label: c.name }));
  const actionItems: PaletteItem[] = actions
    .filter((action) => !term || matches(action.label, term))
    .map((action) => ({ kind: "action", ...action }));

  const sections: PaletteSection[] = [
    { id: "drawings", items: drawingItems },
    { id: "collections", items: collectionItems },
    { id: "actions", items: actionItems },
  ];
  return sections.filter((section) => section.items.length > 0);
};

/** Cmd/Ctrl+K anywhere but the editor (where it inserts a link); with Shift, everywhere. */
export const isPaletteShortcut = (
  event: Pick<
    KeyboardEvent,
    "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
  >,
  inEditor: boolean,
): boolean =>
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  event.key.toLowerCase() === "k" &&
  (event.shiftKey || !inEditor);

export const isEditorPath = (pathname: string): boolean =>
  /^\/(editor|shared)\//.test(pathname);

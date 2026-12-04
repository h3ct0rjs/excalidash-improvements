import { describe, expect, it } from "vitest";
import {
  buildPaletteSections,
  isEditorPath,
  isPaletteShortcut,
} from "../src/components/command-palette/items";

const collections = [
  { id: "c1", name: "Architecture", createdAt: 1 },
  { id: "c2", name: "Notes", createdAt: 2 },
  { id: "trash", name: "Trash", createdAt: 3 },
];
const actions = [
  { id: "new-drawing" as const, label: "New drawing" },
  { id: "settings" as const, label: "Settings" },
];
const drawing = (id: string, name: string, collectionId: string | null) => ({
  id,
  name,
  collectionId,
  updatedAt: 0,
  createdAt: 0,
  version: 1,
});
const key = (event: Partial<KeyboardEvent>) => ({
  key: "k",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...event,
});

describe("command palette items", () => {
  it("lists recent drawings first, then collections and actions, without Trash", () => {
    const sections = buildPaletteSections({
      query: "",
      drawings: [
        drawing("d1", "Cluster map", "c1"),
        drawing("d2", "Loose", null),
      ],
      collections,
      actions,
    });
    expect(sections.map((s) => s.id)).toEqual([
      "drawings",
      "collections",
      "actions",
    ]);
    expect(sections[0].items).toEqual([
      {
        kind: "drawing",
        id: "d1",
        label: "Cluster map",
        detail: "Architecture",
      },
      { kind: "drawing", id: "d2", label: "Loose", detail: undefined },
    ]);
    expect(sections[1].items.map((i) => i.label)).toEqual([
      "Architecture",
      "Notes",
    ]);
  });

  it("filters collections and actions by the query and drops empty sections", () => {
    const sections = buildPaletteSections({
      query: "  ARCH ",
      drawings: [],
      collections,
      actions,
    });
    expect(sections).toEqual([
      {
        id: "collections",
        items: [{ kind: "collection", id: "c1", label: "Architecture" }],
      },
    ]);
    expect(
      buildPaletteSections({
        query: "zzz",
        drawings: [],
        collections,
        actions,
      }),
    ).toEqual([]);
  });

  it("leaves Cmd/Ctrl+K to the editor, which uses it for links", () => {
    expect(isPaletteShortcut(key({ metaKey: true }), false)).toBe(true);
    expect(isPaletteShortcut(key({ ctrlKey: true }), false)).toBe(true);
    expect(isPaletteShortcut(key({ metaKey: true }), true)).toBe(false);
    expect(
      isPaletteShortcut(key({ metaKey: true, shiftKey: true, key: "K" }), true),
    ).toBe(true);
    expect(isPaletteShortcut(key({}), false)).toBe(false);
    expect(isPaletteShortcut(key({ metaKey: true, key: "j" }), false)).toBe(
      false,
    );
    expect(isEditorPath("/editor/abc")).toBe(true);
    expect(isEditorPath("/shared/abc")).toBe(true);
    expect(isEditorPath("/collections")).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  MAX_IDLE_TEMPLATES,
  buildPaletteSections,
} from "../src/components/command-palette/items";
import type { Collection } from "../src/types";
import {
  MAX_TEMPLATES,
  collectionIdFromLocation,
  createDrawingFromTemplate,
  templateTargetFromScreen,
} from "../src/utils/templates";

const actions = [
  { id: "new-drawing" as const, label: "New drawing" },
  { id: "settings" as const, label: "Settings" },
];
const templates = [
  { id: "t1", name: "Flowchart" },
  { id: "t2", name: "Network map" },
];
const build = (query: string, list = templates) =>
  buildPaletteSections({
    query,
    drawings: [],
    collections: [],
    actions,
    templates: list,
  });
const templateItems = (query: string, list = templates) =>
  build(query, list).find((section) => section.id === "templates")?.items ?? [];

describe("command palette templates", () => {
  it("offers one entry per template, between collections and actions", () => {
    const sections = build("");
    expect(sections.map((section) => section.id)).toEqual([
      "templates",
      "actions",
    ]);
    expect(sections[0].items).toEqual([
      {
        kind: "template",
        id: "t1",
        label: "New from template: Flowchart",
        name: "Flowchart",
      },
      {
        kind: "template",
        id: "t2",
        label: "New from template: Network map",
        name: "Network map",
      },
    ]);
  });

  it("finds them by name, by 'template' and by 'new'", () => {
    expect(templateItems("flow").map((item) => item.id)).toEqual(["t1"]);
    expect(templateItems(" NETWORK ").map((item) => item.id)).toEqual(["t2"]);
    expect(templateItems("template")).toHaveLength(2);
    expect(templateItems("new")).toHaveLength(2);
    expect(templateItems("zzz")).toEqual([]);
    // "new" still finds the plain action too
    expect(
      build("new")
        .find((section) => section.id === "actions")
        ?.items.map((item) => item.id),
    ).toEqual(["new-drawing"]);
  });

  it("has no section without templates", () => {
    expect(build("", []).map((section) => section.id)).toEqual(["actions"]);
    expect(
      buildPaletteSections({
        query: "template",
        drawings: [],
        collections: [],
        actions,
      }),
    ).toEqual([]);
  });

  it("lists a few before a query and caps the matches", () => {
    const many = Array.from({ length: MAX_TEMPLATES + 10 }, (_, index) => ({
      id: `t${index}`,
      name: `Layout ${index}`,
    }));
    expect(templateItems("", many)).toHaveLength(MAX_IDLE_TEMPLATES);
    expect(templateItems("layout", many)).toHaveLength(MAX_TEMPLATES);
  });
});

const collection = (
  id: string,
  patch: Partial<Collection> = {},
): Collection => ({ id, name: id, createdAt: 0, ...patch });

describe("template target outside the dashboard", () => {
  it("reads the collection on screen from the dashboard URL", () => {
    expect(collectionIdFromLocation("/collections", "?id=work")).toBe("work");
    expect(collectionIdFromLocation("/collections", "")).toBeNull();
    expect(collectionIdFromLocation("/", "?id=work")).toBeNull();
    expect(collectionIdFromLocation("/editor/abc", "")).toBeNull();
  });

  it("uses that collection only when drawings can be added to it", () => {
    const collections = [
      collection("work"),
      collection("tpl"),
      collection("viewer", { isOwner: false, sharedRole: "view" }),
      collection("editor", { isOwner: false, sharedRole: "edit" }),
      collection("trash"),
    ];
    const target = (id: string | null) =>
      templateTargetFromScreen(id, collections, "tpl");
    expect(target("work")).toBe("work");
    expect(target("editor")).toBe("editor");
    expect(target("viewer")).toBeNull();
    expect(target("tpl")).toBeNull();
    expect(target("trash")).toBeNull();
    expect(target("shared")).toBeNull();
    expect(target("unorganized")).toBeNull();
    expect(target("gone")).toBeNull();
    expect(target(null)).toBeNull();
  });
});

describe("creating a drawing from a template", () => {
  it("duplicates, then renames and moves the copy", async () => {
    const duplicateDrawing = vi.fn(async () => ({ id: "copy" }));
    const updateDrawing = vi.fn(async (id: string) => ({ id, version: 2 }));
    const created = await createDrawingFromTemplate(
      { duplicateDrawing, updateDrawing },
      { id: "t1", name: "Flowchart" },
      "work",
    );
    expect(duplicateDrawing).toHaveBeenCalledWith("t1");
    expect(updateDrawing).toHaveBeenCalledWith("copy", {
      name: "Flowchart",
      collectionId: "work",
    });
    expect(created).toEqual({ id: "copy", version: 2 });
  });

  it("does not touch the copy when duplicating fails", async () => {
    const updateDrawing = vi.fn(async (id: string) => ({ id }));
    await expect(
      createDrawingFromTemplate(
        {
          duplicateDrawing: async () => {
            throw new Error("nope");
          },
          updateDrawing,
        },
        { id: "t1", name: "Flowchart" },
        null,
      ),
    ).rejects.toThrow("nope");
    expect(updateDrawing).not.toHaveBeenCalled();
  });
});

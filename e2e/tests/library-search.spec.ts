import { test, expect } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

/**
 * Fork feature: the editor's library search matches the text inside an item,
 * not only its name, so items that were never named can be found.
 */

const element = (id: string, text?: string) => ({
  id,
  type: text ? "text" : "rectangle",
  x: 0,
  y: 0,
  width: 80,
  height: 40,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
  ...(text
    ? {
        text,
        originalText: text,
        fontSize: 20,
        fontFamily: 5,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        lineHeight: 1.25,
        autoResize: true,
      }
    : {}),
});

test("library search finds items by name and by the text inside them", async ({
  page,
  request,
}) => {
  const drawing = await createDrawing(request, {
    name: `LibrarySearch_${Date.now()}`,
  });
  try {
    await page.goto(`/editor/${drawing.id}`);
    await page.waitForFunction(
      () => (window as any).__EXCALIDASH_EXCALIDRAW_API__,
    );
    const setLibrary = (items: unknown[]) =>
      page.evaluate(
        (libraryItems) =>
          (window as any).__EXCALIDASH_EXCALIDRAW_API__.updateLibrary({
            libraryItems,
            merge: false,
            openLibraryMenu: true,
          }),
        items,
      );
    await setLibrary([
      {
        id: "named",
        status: "published",
        created: 1,
        name: "Kubernetes Pod",
        elements: [element("e1")],
      },
      {
        id: "labelled",
        status: "unpublished",
        created: 2,
        elements: [element("e2"), element("e3", "Database\nserver")],
      },
      {
        id: "bare",
        status: "unpublished",
        created: 3,
        elements: [element("e4")],
      },
    ]);

    const search = page.locator(".layer-ui__library input[type=search]");
    const results = page.locator(".layer-ui__library .library-unit");
    await expect(results).toHaveCount(3);

    await search.fill("pod");
    await expect(results).toHaveCount(1);

    // No name: found through its label, across the line break.
    await search.fill("database server");
    await expect(results).toHaveCount(1);

    await search.fill("nothing-like-this");
    await expect(results).toHaveCount(0);
    await expect(page.getByText("No matching items found")).toBeVisible();

    await setLibrary([]);
  } finally {
    await deleteDrawing(request, drawing.id);
  }
});

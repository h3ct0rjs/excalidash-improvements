import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

/**
 * Fork: the canvas minimap. A small overview in the bottom-right corner of
 * the editor; clicking in it moves the canvas there.
 */

const box = (id: string, x: number, y: number) => ({
  id,
  type: "rectangle",
  x,
  y,
  width: 300,
  height: 200,
  angle: 0,
  strokeColor: "#1971c2",
  backgroundColor: "#a5d8ff",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 0,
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
});

// Far apart, so that the whole scene never fits the screen at 100%.
const scene = () => [
  box("left", 0, 0),
  box("middle", 3000, 400),
  box("right", 6000, 0),
];

const scrollX = (page: Page) =>
  page.evaluate(
    () =>
      (window as any).__EXCALIDASH_EXCALIDRAW_API__?.getAppState().scrollX ??
      null,
  );

const toggle = (page: Page) =>
  page.getByRole("button", { name: "Minimap", exact: true });

test.describe("Canvas minimap", () => {
  test("is off by default, moves the canvas when clicked and is remembered", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Minimap_${Date.now()}`,
      elements: scene(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await expect(
        page.locator("canvas.excalidraw__canvas.interactive"),
      ).toBeVisible();
      const minimap = page.getByTestId("editor-minimap");
      await expect(minimap).toHaveCount(0);
      await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");

      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
      await expect(minimap).toBeVisible();
      await expect(minimap.getByText("Nothing to show yet")).toHaveCount(0);

      // Go to the left end first, then click the right end of the minimap.
      await minimap.click({ position: { x: 12, y: 70 } });
      await expect.poll(() => scrollX(page)).not.toBeNull();
      const before = (await scrollX(page))!;
      await minimap.click({ position: { x: 188, y: 70 } });
      await expect.poll(() => scrollX(page)).toBeLessThan(before - 1000);

      await page.reload();
      await expect(page.getByTestId("editor-minimap")).toBeVisible();
      await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");

      await toggle(page).click();
      await expect(page.getByTestId("editor-minimap")).toHaveCount(0);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("says so when the drawing is empty", async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `Minimap_empty_${Date.now()}`,
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await expect(
        page.locator("canvas.excalidraw__canvas.interactive"),
      ).toBeVisible();
      await toggle(page).click();
      await expect(
        page.getByTestId("editor-minimap").getByText("Nothing to show yet"),
      ).toBeVisible();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });
});

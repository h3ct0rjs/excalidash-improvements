import { test, expect } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import { API_URL, createDrawing, deleteDrawing } from "./helpers/api";

/**
 * Fork: the star in the editor's header. It needs the fork's backend, like
 * the stars of the dashboard, and shares their state.
 */

let drawingIds: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of drawingIds) await deleteDrawing(request, id).catch(() => {});
  drawingIds = [];
});

const favoriteIds = async (request: APIRequestContext) => {
  const response = await request.get(`${API_URL}/drawing-marks`);
  const body = (await response.json()) as { favorites: { id: string }[] };
  return body.favorites.map((entry) => entry.id);
};

test.describe("Star toggle in the editor", () => {
  test("stars and unstars the open drawing", async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `EditorStar_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto(`/editor/${drawing.id}`);
    await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
    const star = page.getByTestId("editor-favorite");
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await expect(star).toHaveAccessibleName("Add to favorites");

    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await expect(star).toHaveAccessibleName("Remove from favorites");
    await expect.poll(() => favoriteIds(request)).toContain(drawing.id);

    // Stored on the server: it survives a reload and shows on the dashboard.
    await page.reload();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await page.goto("/");
    await expect(
      page
        .getByTestId("sidebar-favorites")
        .getByTestId(`favorites-drawing-${drawing.id}`),
    ).toHaveText(drawing.name);
    await expect(
      page.getByTestId(`favorite-drawing-${drawing.id}`),
    ).toHaveAttribute("aria-pressed", "true");

    await page.goto(`/editor/${drawing.id}`);
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => favoriteIds(request)).not.toContain(drawing.id);
  });

  test("a drawing starred on the dashboard is starred in the editor", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `EditorStarred_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await page.locator(`#drawing-card-${drawing.id}`).hover();
    await page.getByTestId(`favorite-drawing-${drawing.id}`).click();
    await expect.poll(() => favoriteIds(request)).toContain(drawing.id);

    await page.goto(`/editor/${drawing.id}`);
    await expect(page.getByTestId("editor-favorite")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("is not offered on a shared link", async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `EditorStarShared_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto(`/shared/${drawing.id}`);
    await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Slides", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("editor-favorite")).toHaveCount(0);
  });
});

import { test, expect, type Page } from "@playwright/test";
import {
  API_URL,
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
  listCollections,
} from "./helpers/api";

/**
 * Fork features that need the fork's backend: starred and recently opened
 * drawings, and collections nested inside other collections.
 */

let drawingIds: string[] = [];
let collectionIds: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of drawingIds) await deleteDrawing(request, id).catch(() => {});
  // Children first, so a parent's delete has nothing left to move up.
  for (const id of [...collectionIds].reverse())
    await deleteCollection(request, id).catch(() => {});
  drawingIds = [];
  collectionIds = [];
});

const toggle = (page: Page, collectionId: string) =>
  page.locator(`[aria-controls="collection-drawings-${collectionId}"]`);
const row = (page: Page, collectionId: string) =>
  page.getByTestId(`collection-row-${collectionId}`);
const parentOf = async (
  request: Parameters<typeof listCollections>[0],
  id: string,
) =>
  (await listCollections(request)).find((c) => c.id === id)?.parentId ?? null;

test.describe("Nested collections", () => {
  test("shows subcollections under their parent once it is expanded", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const parent = await createCollection(request, `Nest_Parent_${stamp}`);
    const child = await createCollection(
      request,
      `Nest_Child_${stamp}`,
      parent.id,
    );
    const grandchild = await createCollection(
      request,
      `Nest_Grand_${stamp}`,
      child.id,
    );
    collectionIds.push(parent.id, child.id, grandchild.id);
    const drawing = await createDrawing(request, {
      name: `Nest_Drawing_${stamp}`,
      collectionId: grandchild.id,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await expect(row(page, parent.id)).toBeVisible();
    await expect(row(page, child.id)).toHaveCount(0);

    await toggle(page, parent.id).click();
    await expect(row(page, child.id)).toBeVisible();
    await expect(row(page, grandchild.id)).toHaveCount(0);
    await toggle(page, child.id).click();
    await toggle(page, grandchild.id).click();
    await expect(page.getByTestId(`tree-drawing-${drawing.id}`)).toBeVisible();

    // Each level sits further right than the one above it.
    const left = async (id: string) =>
      (await row(page, id)
        .getByRole("button", { name: /^Nest_/ })
        .boundingBox())!.x;
    expect(await left(child.id)).toBeGreaterThan(await left(parent.id));
    expect(await left(grandchild.id)).toBeGreaterThan(await left(child.id));

    // The tree comes back the same way after a reload.
    await page.reload();
    await expect(page.getByTestId(`tree-drawing-${drawing.id}`)).toBeVisible();
  });

  test("creates a subcollection from the context menu", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const parent = await createCollection(request, `Sub_Parent_${stamp}`);
    collectionIds.push(parent.id);

    await page.goto("/");
    await row(page, parent.id)
      .getByRole("button", { name: parent.name, exact: true })
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "New Subcollection" }).click();
    const input = page.getByPlaceholder("New subcollection...");
    await input.fill(`Sub_Child_${stamp}`);
    await input.press("Enter");

    await expect
      .poll(async () =>
        (await listCollections(request)).find(
          (c) => c.name === `Sub_Child_${stamp}`,
        ),
      )
      .toBeTruthy();
    const child = (await listCollections(request)).find(
      (c) => c.name === `Sub_Child_${stamp}`,
    )!;
    collectionIds.push(child.id);
    expect(child.parentId).toBe(parent.id);

    // Its parent opens so the new collection is in view.
    await toggle(page, parent.id).click();
    await expect(row(page, child.id)).toBeVisible();
  });

  test("moves a collection with the menu and by dragging", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const a = await createCollection(request, `Move_A_${stamp}`);
    const b = await createCollection(request, `Move_B_${stamp}`);
    const c = await createCollection(request, `Move_C_${stamp}`);
    collectionIds.push(a.id, b.id, c.id);

    await page.goto("/");
    const button = (collection: { id: string; name: string }) =>
      row(page, collection.id).getByRole("button", {
        name: collection.name,
        exact: true,
      });

    // Menu: B goes into A.
    await button(b).click({ button: "right" });
    // A collection is never offered itself as a destination.
    await expect(page.getByTestId(`collection-move-${b.id}`)).toHaveCount(0);
    await page.getByTestId(`collection-move-${a.id}`).click();
    await expect.poll(() => parentOf(request, b.id)).toBe(a.id);
    // The destination opens to show what arrived.
    await expect(row(page, b.id)).toBeVisible();

    // A cannot go into its own subcollection.
    await button(a).click({ button: "right" });
    await expect(page.getByTestId(`collection-move-${b.id}`)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);

    // Drag: C onto B, two levels down.
    await button(c).dragTo(button(b));
    await expect.poll(() => parentOf(request, c.id)).toBe(b.id);
    await expect(row(page, c.id)).toBeVisible();

    // Drag onto the heading: back to the top level.
    await button(c).dragTo(page.getByTestId("collections-header"));
    await expect.poll(() => parentOf(request, c.id)).toBeNull();

    // Menu: B back to the top level.
    await button(b).click({ button: "right" });
    await page.getByTestId("collection-move-top").click();
    await expect.poll(() => parentOf(request, b.id)).toBeNull();
  });

  test("keeps subcollections when their parent is deleted", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const parent = await createCollection(request, `Del_Parent_${stamp}`);
    const child = await createCollection(
      request,
      `Del_Child_${stamp}`,
      parent.id,
    );
    collectionIds.push(parent.id, child.id);

    await page.goto("/");
    await row(page, parent.id)
      .getByRole("button", { name: parent.name, exact: true })
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete Collection" }).click();
    // The menu is gone; the confirmation's button is the one left.
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Delete Collection", exact: true })
      .click();

    await expect(row(page, parent.id)).toHaveCount(0);
    await expect(row(page, child.id)).toBeVisible();
    expect(await parentOf(request, child.id)).toBeNull();
  });
});

test.describe("Favorites and recents", () => {
  test("stars a drawing from its card and lists it in the sidebar", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Fav_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    const card = page.locator(`#drawing-card-${drawing.id}`);
    await card.hover();
    const star = page.getByTestId(`favorite-drawing-${drawing.id}`);
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");

    const favorites = page.getByTestId("sidebar-favorites");
    const entry = favorites.getByTestId(`favorites-drawing-${drawing.id}`);
    await expect(entry).toHaveText(drawing.name);

    // Stored on the server, not in the browser.
    await page.reload();
    await expect(entry).toBeVisible();
    await expect(star).toHaveAttribute("aria-pressed", "true");

    // The sidebar entry opens the drawing.
    await entry.click();
    await expect(page).toHaveURL(new RegExp(`/editor/${drawing.id}`));

    await page.goto("/");
    await entry.hover();
    await favorites
      .getByRole("button", { name: `Remove from favorites: ${drawing.name}` })
      .click();
    await expect(favorites).toHaveCount(0);
    await expect(star).toHaveAttribute("aria-pressed", "false");
  });

  test("stars a drawing from the card and tree context menus", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const collection = await createCollection(request, `FavTree_${stamp}`);
    collectionIds.push(collection.id);
    const drawing = await createDrawing(request, {
      name: `FavTree_Drawing_${stamp}`,
      collectionId: collection.id,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await toggle(page, collection.id).click();
    const item = page.getByTestId(`tree-drawing-${drawing.id}`);
    await item.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add to favorites" }).click();
    const entry = page.getByTestId(`favorites-drawing-${drawing.id}`);
    await expect(entry).toBeVisible();

    await page.locator(`#drawing-card-${drawing.id}`).click({
      button: "right",
    });
    await page
      .getByRole("button", { name: "Remove from favorites", exact: true })
      .click();
    await expect(entry).toHaveCount(0);
  });

  test("lists an opened drawing under Recent and drops it once deleted", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Recent_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await expect(page.getByTestId(`recents-drawing-${drawing.id}`)).toHaveCount(
      0,
    );

    await page.goto(`/editor/${drawing.id}`);
    await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
    await expect
      .poll(async () => {
        const response = await request.get(`${API_URL}/drawing-marks`);
        const body = (await response.json()) as {
          recents: { id: string }[];
        };
        return body.recents.map((entry) => entry.id);
      })
      .toContain(drawing.id);

    await page.goto("/");
    const entry = page.getByTestId(`recents-drawing-${drawing.id}`);
    await expect(entry).toHaveText(drawing.name);

    await deleteDrawing(request, drawing.id);
    await page.reload();
    await expect(entry).toHaveCount(0);
  });
});

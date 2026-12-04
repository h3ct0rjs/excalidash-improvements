import { test, expect, type Page } from "@playwright/test";
import {
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
  getDrawing,
  listDrawings,
} from "./helpers/api";

/**
 * Fork features: the sidebar collection tree (persisted expansion, context
 * menu, drag between collections) and the command palette.
 */

let drawingIds: string[] = [];
let collectionIds: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of drawingIds) await deleteDrawing(request, id).catch(() => {});
  for (const id of collectionIds)
    await deleteCollection(request, id).catch(() => {});
  drawingIds = [];
  collectionIds = [];
});

const expandCollection = (page: Page, collectionId: string) =>
  page.locator(`[aria-controls="collection-drawings-${collectionId}"]`).click();

test.describe("Sidebar collection tree", () => {
  test("keeps a collection expanded after a reload", async ({
    page,
    request,
  }) => {
    const collection = await createCollection(request, `Tree_${Date.now()}`);
    collectionIds.push(collection.id);
    const drawing = await createDrawing(request, {
      name: `TreeDrawing_${Date.now()}`,
      collectionId: collection.id,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await expandCollection(page, collection.id);
    const item = page.getByTestId(`tree-drawing-${drawing.id}`);
    await expect(item).toBeVisible();

    await page.reload();
    await expect(item).toBeVisible();
  });

  test("renames, duplicates and trashes a drawing from its context menu", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const collection = await createCollection(request, `TreeMenu_${stamp}`);
    collectionIds.push(collection.id);
    const drawing = await createDrawing(request, {
      name: `TreeMenu_Drawing_${stamp}`,
      collectionId: collection.id,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await expandCollection(page, collection.id);
    const item = page.getByTestId(`tree-drawing-${drawing.id}`);
    const tree = page.getByTestId(`collection-drawings-${collection.id}`);

    await item.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const input = page.getByLabel("Drawing name");
    await input.fill(`TreeMenu_Renamed_${stamp}`);
    await input.press("Enter");
    await expect(item).toHaveText(`TreeMenu_Renamed_${stamp}`);
    await expect
      .poll(async () => (await getDrawing(request, drawing.id)).name)
      .toBe(`TreeMenu_Renamed_${stamp}`);
    // The dashboard grid behind the sidebar follows the rename.
    await expect(page.locator(`#drawing-card-${drawing.id}`)).toContainText(
      `TreeMenu_Renamed_${stamp}`,
    );

    await item.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(tree.getByRole("link")).toHaveCount(2);
    const all = await listDrawings(request, { collectionId: collection.id });
    drawingIds.push(...all.map((d) => d.id));

    await item.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to Trash" }).click();
    await expect(item).toHaveCount(0);
    await expect(tree.getByRole("link")).toHaveCount(1);
    await expect
      .poll(async () => (await getDrawing(request, drawing.id)).collectionId)
      .toBe("trash");
  });

  test("moves a drawing by dragging it onto another collection", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const source = await createCollection(request, `TreeSrc_${stamp}`);
    const target = await createCollection(request, `TreeDst_${stamp}`);
    collectionIds.push(source.id, target.id);
    const drawing = await createDrawing(request, {
      name: `TreeDrag_${stamp}`,
      collectionId: source.id,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await expandCollection(page, source.id);
    await expandCollection(page, target.id);
    const item = page.getByTestId(`tree-drawing-${drawing.id}`);
    await expect(item).toBeVisible();

    await item.dragTo(
      page.getByRole("button", { name: target.name, exact: true }),
    );

    await expect(
      page.getByTestId(`collection-drawings-${target.id}`).getByRole("link"),
    ).toHaveText(`TreeDrag_${stamp}`);
    await expect(
      page.getByTestId(`collection-drawings-${source.id}`),
    ).toContainText("No drawings");
    expect((await getDrawing(request, drawing.id)).collectionId).toBe(
      target.id,
    );
  });
});

test.describe("Command palette", () => {
  test("finds a drawing from the dashboard and opens it", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Palette_Target_${Date.now()}`,
    });
    drawingIds.push(drawing.id);

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("ControlOrMeta+k");

    const palette = page.getByRole("dialog", { name: "Command palette" });
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    await input.fill(drawing.name);
    await expect(palette.getByRole("option")).toHaveText([drawing.name]);
    await input.press("Enter");

    await expect(page).toHaveURL(new RegExp(`/editor/${drawing.id}$`));
    await expect(palette).toHaveCount(0);
  });

  test("opens from the sidebar button, goes to a collection and closes on Escape", async ({
    page,
    request,
  }) => {
    const collection = await createCollection(request, `Palette_${Date.now()}`);
    collectionIds.push(collection.id);

    await page.goto("/settings");
    await page.getByRole("button", { name: /^Search/ }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill(collection.name);
    await palette.getByRole("option", { name: collection.name }).click();
    await expect(page).toHaveURL(
      new RegExp(`/collections\\?id=${collection.id}$`),
    );
    await expect(
      page.getByRole("heading", { name: collection.name }),
    ).toBeVisible();
  });

  test("in the editor only the Shift shortcut opens it, and typing stays out of the canvas", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const current = await createDrawing(request, {
      name: `Palette_A_${stamp}`,
    });
    const other = await createDrawing(request, { name: `Palette_B_${stamp}` });
    drawingIds.push(current.id, other.id);

    await page.goto(`/editor/${current.id}`);
    await page.locator(".excalidraw canvas").first().waitFor();
    const palette = page.getByRole("dialog", { name: "Command palette" });

    // Cmd/Ctrl+K belongs to the editor (insert link).
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+Shift+k");
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    // "r" would otherwise select the rectangle tool.
    await input.pressSequentially(`Palette_B_${stamp}`);
    await expect(palette.getByRole("option")).toHaveText([other.name]);
    await input.press("Enter");

    await expect(page).toHaveURL(new RegExp(`/editor/${other.id}$`));
    await page.locator(".excalidraw canvas").first().waitFor();
    expect((await getDrawing(request, current.id)).elements).toEqual([]);
  });
});

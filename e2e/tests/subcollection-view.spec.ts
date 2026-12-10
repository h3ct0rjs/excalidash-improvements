import { test, expect, type Page } from "@playwright/test";
import {
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
} from "./helpers/api";

/**
 * Fork: a collection opened on the dashboard can also list the drawings of
 * its subcollections.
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

const card = (page: Page, drawingId: string) =>
  page.locator(`#drawing-card-${drawingId}`);
const cards = (page: Page) => page.locator('[id^="drawing-card-"]');

test("a collection lists its subcollections' drawings when asked to", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const parent = await createCollection(request, `Sub_Parent_${stamp}`);
  const child = await createCollection(
    request,
    `Sub_Child_${stamp}`,
    parent.id,
  );
  const leaf = await createCollection(request, `Sub_Leaf_${stamp}`);
  collectionIds.push(parent.id, child.id, leaf.id);
  const inParent = await createDrawing(request, {
    name: `Sub_InParent_${stamp}`,
    collectionId: parent.id,
  });
  const inChild = await createDrawing(request, {
    name: `Sub_InChild_${stamp}`,
    collectionId: child.id,
  });
  drawingIds.push(inParent.id, inChild.id);

  const toggle = page.getByRole("button", { name: "Include subcollections" });

  // Starts off: only the collection's own drawing.
  await page.goto(`/collections?id=${parent.id}`);
  await expect(card(page, inParent.id)).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(cards(page)).toHaveCount(1);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, inChild.id)).toBeVisible();
  await expect(card(page, inParent.id)).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  // The card says which subcollection its drawing is in.
  await expect(
    page.getByTestId(`collection-picker-${inChild.id}`),
  ).toContainText(child.name);

  // The choice is remembered.
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, inChild.id)).toBeVisible();
  await expect(cards(page)).toHaveCount(2);

  // A collection without subcollections has no toggle.
  await page.goto(`/collections?id=${leaf.id}`);
  await expect(
    page.getByRole("heading", { name: leaf.name, level: 1 }),
  ).toBeVisible();
  await expect(toggle).toHaveCount(0);

  // Off again: back to the collection's own drawing.
  await page.goto(`/collections?id=${parent.id}`);
  await expect(card(page, inChild.id)).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, inChild.id)).toHaveCount(0);
  await expect(card(page, inParent.id)).toBeVisible();
});

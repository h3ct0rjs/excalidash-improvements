import { test, expect } from "@playwright/test";
import {
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
  getDrawing,
  listCollections,
  listDrawings,
} from "./helpers/api";

/**
 * Fork: drawings kept in the "Templates" collection are offered as starting
 * points next to the New Drawing button, and in the command palette.
 */

let drawingIds: string[] = [];
let collectionIds: string[] = [];

const removeTemplatesCollections = async (
  request: Parameters<typeof listCollections>[0],
) => {
  for (const collection of await listCollections(request)) {
    if (collection.name.trim().toLowerCase() === "templates")
      await deleteCollection(request, collection.id).catch(() => {});
  }
};

test.beforeEach(async ({ request }) => {
  // A collection left behind by an interrupted run would win over a new one.
  await removeTemplatesCollections(request);
});

test.afterEach(async ({ request }) => {
  for (const id of drawingIds) await deleteDrawing(request, id).catch(() => {});
  for (const id of collectionIds)
    await deleteCollection(request, id).catch(() => {});
  drawingIds = [];
  collectionIds = [];
});

const element = {
  id: "template-rect",
  type: "rectangle",
  x: 100,
  y: 100,
  width: 200,
  height: 100,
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
};

test("the template menu only appears once a Templates collection exists", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "New Drawing", exact: true }),
  ).toBeVisible();
  const menuButton = page.getByRole("button", {
    name: "New drawing from a template",
  });
  await expect(menuButton).toHaveCount(0);

  const templates = await createCollection(request, "Templates");
  collectionIds.push(templates.id);
  await page.reload();
  await menuButton.click();
  await expect(
    page.getByRole("menu", { name: "Templates" }).getByText("No templates yet"),
  ).toBeVisible();
});

test("a drawing made from a template is a copy in the collection on screen", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const templates = await createCollection(request, "Templates");
  const work = await createCollection(request, `Tpl_Work_${stamp}`);
  collectionIds.push(templates.id, work.id);
  const template = await createDrawing(request, {
    name: `Tpl_Flowchart_${stamp}`,
    collectionId: templates.id,
    elements: [element],
  });
  drawingIds.push(template.id);

  await page.goto("/");
  await page.getByTestId(`collection-row-${work.id}`).click();
  await page
    .getByRole("button", { name: "New drawing from a template" })
    .click();
  await page
    .getByRole("menu", { name: "Templates" })
    .getByRole("menuitem", { name: template.name })
    .click();

  await page.waitForURL(/\/editor\/(?!.*undefined)/);
  const copyId = page.url().split("/editor/")[1].split(/[?#]/)[0];
  drawingIds.push(copyId);
  expect(copyId).not.toBe(template.id);

  const copy = await getDrawing(request, copyId);
  expect(copy.name).toBe(template.name);
  expect(copy.collectionId).toBe(work.id);
  expect(copy.elements?.map((e) => e.id)).toEqual(["template-rect"]);

  // The template itself is untouched and still the only one.
  const original = await getDrawing(request, template.id);
  expect(original.collectionId).toBe(templates.id);
  const inTemplates = await listDrawings(request, {
    collectionId: templates.id,
  });
  expect(inTemplates.map((d) => d.id)).toEqual([template.id]);
});

test("from inside the Templates collection the copy goes to Unorganized", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const templates = await createCollection(request, "Templates");
  collectionIds.push(templates.id);
  const template = await createDrawing(request, {
    name: `Tpl_Inside_${stamp}`,
    collectionId: templates.id,
  });
  drawingIds.push(template.id);

  await page.goto("/");
  await page.getByTestId(`collection-row-${templates.id}`).click();
  await page
    .getByRole("button", { name: "New drawing from a template" })
    .click();
  await page.getByRole("menuitem", { name: template.name }).click();
  await page.waitForURL(/\/editor\//);
  const copyId = page.url().split("/editor/")[1].split(/[?#]/)[0];
  drawingIds.push(copyId);
  expect((await getDrawing(request, copyId)).collectionId).toBeNull();
});

test("the command palette makes a drawing from a template in the collection on screen", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const templates = await createCollection(request, "Templates");
  const work = await createCollection(request, `Tpl_Palette_${stamp}`);
  collectionIds.push(templates.id, work.id);
  const template = await createDrawing(request, {
    name: `Tpl_Wireframe_${stamp}`,
    collectionId: templates.id,
    elements: [element],
  });
  drawingIds.push(template.id);

  await page.goto(`/collections?id=${work.id}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const entry = palette.getByRole("option", {
    name: `New from template: ${template.name}`,
    exact: true,
  });
  // Listed before anything is typed, and found by "template" or by name.
  await expect(entry).toBeVisible();
  const input = palette.getByRole("combobox");
  await input.fill("template");
  await expect(entry).toBeVisible();
  await input.fill(template.name);
  await entry.click();

  await page.waitForURL(/\/editor\/(?!.*undefined)/);
  await expect(palette).toHaveCount(0);
  const copyId = page.url().split("/editor/")[1].split(/[?#]/)[0];
  drawingIds.push(copyId);
  expect(copyId).not.toBe(template.id);

  const copy = await getDrawing(request, copyId);
  expect(copy.name).toBe(template.name);
  expect(copy.collectionId).toBe(work.id);
  expect(copy.elements?.map((e) => e.id)).toEqual(["template-rect"]);
  expect((await getDrawing(request, template.id)).collectionId).toBe(
    templates.id,
  );
});

test("from the editor the palette's template copy goes to Unorganized", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const templates = await createCollection(request, "Templates");
  const work = await createCollection(request, `Tpl_Editor_${stamp}`);
  collectionIds.push(templates.id, work.id);
  const template = await createDrawing(request, {
    name: `Tpl_FromEditor_${stamp}`,
    collectionId: templates.id,
    elements: [element],
  });
  const current = await createDrawing(request, {
    name: `Tpl_Current_${stamp}`,
    collectionId: work.id,
  });
  drawingIds.push(template.id, current.id);

  await page.goto(`/editor/${current.id}`);
  await page.locator(".excalidraw canvas").first().waitFor();
  await page.keyboard.press("ControlOrMeta+Shift+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.pressSequentially(`FromEditor_${stamp}`);
  await palette
    .getByRole("option", {
      name: `New from template: ${template.name}`,
      exact: true,
    })
    .click();

  await page.waitForURL(
    (url) =>
      url.pathname.startsWith("/editor/") &&
      !url.pathname.includes(current.id) &&
      !url.pathname.includes("undefined"),
  );
  const copyId = page.url().split("/editor/")[1].split(/[?#]/)[0];
  drawingIds.push(copyId);
  expect(copyId).not.toBe(template.id);
  const copy = await getDrawing(request, copyId);
  expect(copy.name).toBe(template.name);
  expect(copy.collectionId).toBeNull();
  expect(copy.elements?.map((e) => e.id)).toEqual(["template-rect"]);
});

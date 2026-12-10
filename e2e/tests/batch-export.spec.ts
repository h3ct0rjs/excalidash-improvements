import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { test, expect, type Page } from "@playwright/test";
import {
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
} from "./helpers/api";

/**
 * Fork: several drawings selected on the dashboard are downloaded as one zip
 * with a file per drawing.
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

const shape = (id: string, type: "rectangle" | "ellipse" | "diamond") => ({
  id,
  type,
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
});

/** The files of a zip, read from its central directory. */
const readZip = (zip: Buffer): Map<string, Buffer> => {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  expect(end, "end of central directory").toBeGreaterThanOrEqual(0);
  const count = zip.readUInt16LE(end + 10);
  const files = new Map<string, Buffer>();
  let entry = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(entry)).toBe(0x02014b50);
    const method = zip.readUInt16LE(entry + 10);
    const compressedSize = zip.readUInt32LE(entry + 20);
    const nameLength = zip.readUInt16LE(entry + 28);
    const extraLength = zip.readUInt16LE(entry + 30);
    const commentLength = zip.readUInt16LE(entry + 32);
    const local = zip.readUInt32LE(entry + 42);
    const name = zip.toString("utf8", entry + 46, entry + 46 + nameLength);
    const dataStart =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    files.set(name, method === 0 ? data : inflateRawSync(data));
    entry += 46 + nameLength + extraLength + commentLength;
  }
  return files;
};

const selectCard = async (page: Page, drawingId: string) => {
  const card = page.locator(`#drawing-card-${drawingId}`);
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  const toggle = card.getByTestId(`select-drawing-${drawingId}`);
  await card.hover();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
};

test("selected drawings are exported as one zip of .excalidraw files", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  // A collection of their own keeps the three cards on the first page.
  const collection = await createCollection(request, `BatchExp_${stamp}`);
  collectionIds.push(collection.id);
  const first = await createDrawing(request, {
    collectionId: collection.id,
    name: `BatchExp_${stamp}_Alpha`,
    elements: [shape("alpha-rect", "rectangle")],
  });
  const second = await createDrawing(request, {
    collectionId: collection.id,
    name: `BatchExp_${stamp}_Beta`,
    elements: [shape("beta-ellipse", "ellipse")],
  });
  const third = await createDrawing(request, {
    collectionId: collection.id,
    name: `BatchExp_${stamp}_Gamma`,
    elements: [shape("gamma-diamond", "diamond")],
  });
  drawingIds.push(first.id, second.id, third.id);

  await page.goto(`/collections?id=${collection.id}`);
  await expect(page.locator(`#drawing-card-${third.id}`)).toBeVisible();

  // With nothing selected the same button exports the whole collection.
  await expect(
    page.getByRole("button", { name: "Export collection" }),
  ).toBeEnabled();
  const exportButton = page.getByRole("button", { name: "Export selected" });
  await expect(exportButton).toHaveCount(0);
  await selectCard(page, first.id);
  await selectCard(page, second.id);
  await expect(page.getByText("2 selected")).toBeVisible();

  await exportButton.click();
  const menu = page.getByRole("menu", { name: "Export selected" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    /\.excalidraw files/,
    /PNG images/,
    /SVG images/,
  ]);
  const downloadPromise = page.waitForEvent("download");
  await menu.getByRole("menuitem", { name: ".excalidraw files" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^excalidash-export-\d{4}-\d{2}-\d{2}\.zip$/,
  );

  const files = readZip(await readFile((await download.path())!));
  expect([...files.keys()].sort()).toEqual([
    `${first.name}.excalidraw`,
    `${second.name}.excalidraw`,
  ]);
  expect(files.has(`${third.name}.excalidraw`)).toBe(false);

  const document = JSON.parse(
    files.get(`${first.name}.excalidraw`)!.toString("utf8"),
  );
  expect(document.type).toBe("excalidraw");
  expect(document.version).toBe(2);
  expect(
    document.elements.map((element: { id: string }) => element.id),
  ).toEqual(["alpha-rect"]);
  expect(document.files).toEqual({});

  // The export leaves the button ready for another one.
  await expect(exportButton).toBeEnabled();
});

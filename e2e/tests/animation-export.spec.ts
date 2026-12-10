import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

/**
 * Fork feature: animations can be exported as a GIF or a video, for tools
 * that cannot play an animated SVG.
 */

const base = (id: string, type: string, x: number, y: number) => ({
  id,
  type,
  x,
  y,
  width: 200,
  height: 0,
  angle: 0,
  strokeColor: "#1971c2",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 4,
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

const line = (id: string, y: number, animation: Record<string, unknown>) => ({
  ...base(id, "arrow", 0, y),
  points: [
    [0, 0],
    [200, 0],
  ],
  lastCommittedPoint: null,
  startBinding: null,
  endBinding: null,
  startArrowhead: null,
  endArrowhead: "arrow",
  elbowed: false,
  customData: { animation },
});

const animatedScene = () => [
  line("flow", 0, {
    type: "flow",
    direction: "forward",
    duration: 1000,
    dashLength: 12,
    gapLength: 8,
  }),
  line("draw", 60, {
    type: "draw",
    direction: "forward",
    duration: 500,
    dashLength: 12,
    gapLength: 8,
  }),
];

/**
 * Splits a GIF into the colour table and pixel data of each of its frames,
 * and reads the Graphic Control Extension that precedes each of them.
 */
const parseGif = (bytes: Buffer) => {
  expect(bytes.subarray(0, 6).toString("latin1")).toBe("GIF89a");
  const tableSize = (flags: number) =>
    flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0;
  let offset = 13 + tableSize(bytes[10]);
  const skipSubBlocks = () => {
    const start = offset;
    while (bytes[offset] !== 0) {
      offset += bytes[offset] + 1;
    }
    offset += 1;
    return bytes.subarray(start, offset).toString("base64");
  };
  const frames: string[] = [];
  const controls: {
    transparent: boolean;
    disposal: number;
    transparentIndex: number;
  }[] = [];
  while (offset < bytes.length && bytes[offset] !== 0x3b) {
    if (bytes[offset] === 0x21) {
      if (bytes[offset + 1] === 0xf9) {
        // block size, packed fields, delay (2 bytes), transparent index
        const packed = bytes[offset + 3];
        controls.push({
          transparent: (packed & 1) === 1,
          disposal: (packed >> 2) & 7,
          transparentIndex: bytes[offset + 6],
        });
      }
      offset += 2;
      skipSubBlocks();
    } else if (bytes[offset] === 0x2c) {
      // a frame is its own colour table plus the pixels indexing into it
      const tableEnd = offset + 10 + tableSize(bytes[offset + 9]);
      const table = bytes.subarray(offset + 10, tableEnd).toString("base64");
      offset = tableEnd + 1;
      frames.push(table + skipSubBlocks());
    } else {
      throw new Error(`Unexpected GIF block at ${offset}`);
    }
  }
  return { frames, controls };
};

const readGifFrames = (bytes: Buffer) => parseGif(bytes).frames;

test.describe("Animation export", () => {
  test("exports an animated drawing as a GIF whose frames differ", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `AnimExport_${Date.now()}`,
      elements: animatedScene(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await page.getByRole("button", { name: "Export animation" }).click();
      const dialog = page.getByRole("dialog", { name: "Export animation" });
      await expect(
        dialog.getByTestId("animation-export-preview").locator("svg"),
      ).toBeVisible();
      // cycles of 1 s and 0.5 s line up every second
      await expect(dialog.getByLabel("Length (seconds)")).toHaveValue("1");
      await expect(
        dialog.getByTestId("animation-export-summary"),
      ).toContainText("20 frames");
      await dialog.getByLabel("Size").selectOption("1");
      await dialog.getByLabel("Frames per second").selectOption("10");

      const downloadPromise = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export GIF" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/^AnimExport_\d+\.gif$/);

      const { frames, controls } = parseGif(
        await readFile((await download.path())!),
      );
      expect(frames).toHaveLength(10);
      expect(new Set(frames).size).toBeGreaterThan(5);
      // the background is painted unless it is asked to be left out
      expect(controls).toHaveLength(10);
      expect(controls.some((control) => control.transparent)).toBe(false);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("exports a GIF with a transparent background", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `AnimClear_${Date.now()}`,
      elements: animatedScene(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await page.getByRole("button", { name: "Export animation" }).click();
      const dialog = page.getByRole("dialog", { name: "Export animation" });
      const preview = dialog.getByTestId("animation-export-preview");
      await expect(preview.locator("svg")).toBeVisible();
      await expect(preview.locator("svg > rect")).toHaveCount(1);

      // only a GIF can leave the background out
      const transparent = dialog.getByLabel("Transparent background");
      await dialog.getByLabel("Format").selectOption("video");
      await expect(transparent).toHaveCount(0);
      await dialog.getByLabel("Format").selectOption("gif");
      await transparent.check();
      // the preview is drawn again, without the background rectangle
      await expect(preview.locator("svg > rect")).toHaveCount(0);
      await expect(preview.locator("animate").first()).toBeAttached();
      await expect(dialog.getByLabel("Length (seconds)")).toHaveValue("1");
      await dialog.getByLabel("Size").selectOption("1");
      await dialog.getByLabel("Frames per second").selectOption("10");

      const downloadPromise = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export GIF" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/^AnimClear_\d+\.gif$/);

      const { frames, controls } = parseGif(
        await readFile((await download.path())!),
      );
      expect(frames).toHaveLength(10);
      expect(new Set(frames).size).toBeGreaterThan(5);
      // every frame has a transparent colour and replaces the one before it
      // (disposal method 2), so the moving parts leave no trail
      expect(controls).toHaveLength(10);
      for (const control of controls) {
        expect(control).toEqual({
          transparent: true,
          disposal: 2,
          transparentIndex: 0,
        });
      }
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("records a video", async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `AnimVideo_${Date.now()}`,
      elements: animatedScene(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await page.getByRole("button", { name: "Export animation" }).click();
      const dialog = page.getByRole("dialog", { name: "Export animation" });
      await dialog.getByLabel("Format").selectOption("video");
      await dialog.getByLabel("Size").selectOption("1");
      await dialog.getByLabel("Length (seconds)").fill("0.5");

      const downloadPromise = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export video" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(
        /^AnimVideo_\d+\.(mp4|webm)$/,
      );
      const bytes = await readFile((await download.path())!);
      expect(bytes.length).toBeGreaterThan(1000);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("animates a group as one from the Animate panel and exports it", async ({
    page,
    request,
  }) => {
    const shape = (id: string, x: number) => ({
      ...base(id, "rectangle", x, 0),
      height: 80,
      width: 80,
      backgroundColor: "#ffec99",
      groupIds: ["group-1"],
    });
    const drawing = await createDrawing(request, {
      name: `AnimGroup_${Date.now()}`,
      elements: [shape("left", 0), shape("right", 120)],
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await page.locator(".animation-sidebar-trigger").click();
      const panel = page.locator(".animation-sidebar");
      const group = panel.locator('[data-shape-key="group-1"]');
      await expect(group).toContainText("Group 1 · 2 elements");
      await group.getByRole("combobox").selectOption("pulse");
      await expect(group.getByLabel("Duration (ms)")).toHaveValue("1500");

      // both members carry the animation, so they move as one
      const animated = await page.evaluate(() =>
        (window as any).__EXCALIDASH_EXCALIDRAW_API__
          .getSceneElements()
          .map((element: any) => element.customData?.shapeAnimation?.type),
      );
      expect(animated).toEqual(["pulse", "pulse"]);

      await panel.getByRole("button", { name: "Export GIF / video" }).click();
      const dialog = page.getByRole("dialog", { name: "Export animation" });
      await expect(dialog.getByLabel("Length (seconds)")).toHaveValue("1.5");
      await expect(
        dialog.getByTestId("animation-export-preview").locator("animate"),
      ).toHaveCount(2);
      await dialog.getByLabel("Size").selectOption("1");
      await dialog.getByLabel("Frames per second").selectOption("10");

      const downloadPromise = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export GIF" }).click();
      const frames = readGifFrames(
        await readFile((await (await downloadPromise).path())!),
      );
      expect(frames).toHaveLength(15);
      // a pulse is symmetric, so half of its frames repeat
      expect(new Set(frames).size).toBeGreaterThan(5);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("explains when there is nothing to export", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `AnimNone_${Date.now()}`,
      elements: [{ ...base("box", "rectangle", 0, 0), height: 80 }],
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await page.getByRole("button", { name: "Export animation" }).click();
      const dialog = page.getByRole("dialog", { name: "Export animation" });
      await expect(dialog.getByText("has no animations yet")).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Export GIF" }),
      ).toBeDisabled();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });
});

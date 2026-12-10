import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createDrawing, deleteDrawing, getDrawing } from "./helpers/api";

/**
 * Fork: presentations. Every frame of a drawing is a slide; the Slides panel
 * lists and reorders them and starts present mode.
 */

const base = (
  id: string,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
) => ({
  id,
  type,
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: "#1971c2",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 4,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null as string | null,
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

const frame = (id: string, name: string | null, x: number) => ({
  ...base(id, "frame", x, 0, 800, 450),
  strokeColor: "#bbb",
  strokeWidth: 2,
  name,
});

const box = (id: string, frameId: string, x: number, color: string) => ({
  ...base(id, "rectangle", x + 100, 100, 300, 200),
  frameId,
  backgroundColor: color,
});

const flowArrow = (id: string, frameId: string, x: number) => ({
  ...base(id, "arrow", x + 100, 380, 400, 0),
  frameId,
  points: [
    [0, 0],
    [400, 0],
  ],
  lastCommittedPoint: null,
  startBinding: null,
  endBinding: null,
  startArrowhead: null,
  endArrowhead: "arrow",
  elbowed: false,
  customData: {
    animation: {
      type: "flow",
      direction: "forward",
      duration: 1000,
      dashLength: 12,
      gapLength: 8,
    },
  },
});

const deck = () => [
  frame("intro", "Intro", 0),
  box("intro-box", "intro", 0, "#ffc9c9"),
  frame("middle", "Middle", 1000),
  box("middle-box", "middle", 1000, "#b2f2bb"),
  flowArrow("middle-arrow", "middle", 1000),
  frame("unnamed", null, 2000),
  box("unnamed-box", "unnamed", 2000, "#a5d8ff"),
  // Not on any slide.
  { ...base("loose", "ellipse", 0, 900, 200, 200) },
];

const slideTitles = (page: Page) =>
  page
    .getByRole("dialog", { name: "Slides" })
    .getByTestId("slide-row")
    .locator("span.truncate")
    .allTextContents();

const openSlides = async (page: Page) => {
  await page.getByRole("button", { name: "Slides", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Slides" });
  await expect(panel).toBeVisible();
  return panel;
};

test.describe("Presentations", () => {
  test("lists the frames as slides and presents them with the keyboard", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Deck_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await expect(panel.getByTestId("slide-row")).toHaveCount(3);
      expect(await slideTitles(page)).toEqual(["Intro", "Middle", "Slide 3"]);
      await expect(
        panel.getByRole("img", { name: "Preview of Intro" }).locator("svg"),
      ).toBeVisible();

      await panel.getByRole("button", { name: "Present", exact: true }).click();
      const show = page.getByRole("dialog", { name: "Presentation" });
      await expect(show).toBeVisible();
      await expect(panel).toHaveCount(0);
      const counter = show.getByTestId("slide-counter");
      await expect(counter).toHaveText("1 / 3");
      await expect(
        show.getByRole("img", { name: "Intro" }).locator("svg"),
      ).toBeVisible();
      // Only this slide is drawn: one filled box, and no flow animation.
      await expect(show.locator("svg animate")).toHaveCount(0);

      await page.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("2 / 3");
      // The slide's animation from the Animate panel plays here.
      await expect(show.locator("svg animate").first()).toBeAttached();

      await page.keyboard.press("Space");
      await expect(counter).toHaveText("3 / 3");
      await page.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("3 / 3");
      await expect(
        show.getByRole("button", { name: "Next slide" }),
      ).toBeDisabled();

      await page.keyboard.press("Home");
      await expect(counter).toHaveText("1 / 3");
      await show.getByRole("button", { name: "Next slide" }).click();
      await expect(counter).toHaveText("2 / 3");
      await page.keyboard.press("ArrowLeft");
      await expect(counter).toHaveText("1 / 3");

      // Enter on a focused control presses it; it does not change slide.
      await show.getByRole("button", { name: "Exit presentation" }).focus();
      await page.keyboard.press("Tab");
      await expect(
        show.getByRole("button", { name: "Next slide" }),
      ).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await expect(show).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Slides", exact: true }),
      ).toBeFocused();

      await page.getByRole("button", { name: "Slides", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Slides" })
        .getByRole("button", { name: "Present", exact: true })
        .click();
      await expect(counter).toHaveText("1 / 3");
      await page.keyboard.press("Escape");
      await expect(show).toHaveCount(0);
      // The keys went to the presentation, not to the drawing under it.
      const saved = await getDrawing(request, drawing.id);
      expect(
        (saved.elements as { isDeleted?: boolean }[]).filter(
          (element) => !element.isDeleted,
        ),
      ).toHaveLength(deck().length);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("reordering slides is saved with the drawing", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckOrder_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await panel.getByRole("button", { name: "Move Slide 3 up" }).click();
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Intro", "Slide 2", "Middle"]);
      await panel.getByRole("button", { name: "Move Intro down" }).click();
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Slide 1", "Intro", "Middle"]);

      // Dragging does the same: the last slide onto the first, and back.
      // A taller window, so the three rows fit in the list without scrolling.
      await page.setViewportSize({ width: 1280, height: 1000 });
      const rows = panel.getByTestId("slide-row");
      await rows.nth(2).dragTo(rows.nth(0));
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Middle", "Slide 2", "Intro"]);
      await rows.nth(0).dragTo(rows.nth(2));
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Slide 1", "Intro", "Middle"]);

      // Present from the second slide.
      await panel.getByRole("button", { name: "Present from Intro" }).click();
      const show = page.getByRole("dialog", { name: "Presentation" });
      await expect(show.getByTestId("slide-counter")).toHaveText("2 / 3");
      await expect(show.getByRole("img", { name: "Intro" })).toBeVisible();
      await show.getByRole("button", { name: "Exit presentation" }).click();
      await expect(show).toHaveCount(0);

      await expect
        .poll(
          async () => {
            const saved = await getDrawing(request, drawing.id);
            const order = (id: string) =>
              (
                saved.elements as {
                  id: string;
                  customData?: { slideOrder?: number };
                }[]
              ).find((element) => element.id === id)?.customData?.slideOrder;
            return [order("unnamed"), order("intro"), order("middle")];
          },
          { timeout: 20000 },
        )
        .toEqual([0, 1, 2]);

      await page.reload();
      await openSlides(page);
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Slide 1", "Intro", "Middle"]);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("a drawing without frames explains how to make slides", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `NoDeck_${Date.now()}`,
      elements: [{ ...base("loose", "ellipse", 0, 0, 200, 200) }],
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await expect(panel).toContainText("No slides yet");
      await expect(
        panel.getByRole("button", { name: "Present", exact: true }),
      ).toBeDisabled();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("a link with ?present=1 opens straight into present mode", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckLink_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}?present=1&slide=2`);
      const show = page.getByRole("dialog", { name: "Presentation" });
      await expect(show).toBeVisible();
      await expect(show.getByTestId("slide-counter")).toHaveText("2 / 3");
      await expect(show.getByRole("img", { name: "Middle" })).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(show).toHaveCount(0);
      // The link's parameters are gone, so a reload does not present again.
      await expect
        .poll(() => new URL(page.url()).searchParams.has("present"))
        .toBe(false);
      expect(new URL(page.url()).searchParams.has("slide")).toBe(false);
      expect(new URL(page.url()).pathname).toBe(`/editor/${drawing.id}`);

      await page.reload();
      await openSlides(page);
      await expect(show).toHaveCount(0);

      // The panel hands out the same kind of link.
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"]);
      await page
        .getByRole("dialog", { name: "Slides" })
        .getByRole("button", { name: "Copy presentation link" })
        .click();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toMatch(new RegExp(`/editor/${drawing.id}\\?present=1$`));
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("the laser pointer is toggled with L and keeps clicks from advancing", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckLaser_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}?present=1`);
      const show = page.getByRole("dialog", { name: "Presentation" });
      const counter = show.getByTestId("slide-counter");
      await expect(counter).toHaveText("1 / 3");
      const laser = show.getByRole("button", { name: "Laser pointer" });
      const stage = show.getByTestId("presentation-stage");
      await expect(laser).toHaveAttribute("aria-pressed", "false");
      await expect(show.getByTestId("laser-layer")).toHaveCount(0);

      await page.keyboard.press("l");
      await expect(laser).toHaveAttribute("aria-pressed", "true");
      await expect(show.getByTestId("laser-layer")).toBeAttached();
      await stage.hover({ position: { x: 200, y: 150 } });
      await stage.click({ position: { x: 220, y: 160 } });
      await stage.click({ position: { x: 240, y: 170 } });
      await expect(counter).toHaveText("1 / 3");
      // The keys still change slide.
      await page.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("2 / 3");

      // The button turns it off; a click is "next" again.
      await laser.click();
      await expect(laser).toHaveAttribute("aria-pressed", "false");
      await expect(show.getByTestId("laser-layer")).toHaveCount(0);
      await stage.click({ position: { x: 220, y: 160 } });
      await expect(counter).toHaveText("3 / 3");
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("frames that share an order number are renumbered when the panel opens", async ({
    page,
    request,
  }) => {
    // What pasting a slide leaves: "Middle" carries the number "Intro" has.
    const elements = deck().map((element) =>
      element.id === "intro" || element.id === "middle"
        ? { ...element, customData: { slideOrder: 0 } }
        : element,
    );
    const drawing = await createDrawing(request, {
      name: `DeckDuplicates_${Date.now()}`,
      elements,
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      await openSlides(page);
      // The first holder keeps its place; the other one goes last.
      await expect
        .poll(() => slideTitles(page))
        .toEqual(["Intro", "Slide 2", "Middle"]);

      await expect
        .poll(
          async () => {
            const saved = await getDrawing(request, drawing.id);
            const order = (id: string) =>
              (
                saved.elements as {
                  id: string;
                  customData?: { slideOrder?: number };
                }[]
              ).find((element) => element.id === id)?.customData?.slideOrder;
            return [order("intro"), order("unnamed"), order("middle")];
          },
          { timeout: 20000 },
        )
        .toEqual([0, 1, 2]);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("speaker notes typed in the panel are saved with the drawing", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckNotes_${Date.now()}`,
      elements: deck(),
    });
    const text = "Welcome everyone\nThen show the <b>plan</b>";
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await expect(panel.getByTestId("slide-notes-dot")).toHaveCount(0);
      await expect(panel.getByTestId("slide-notes")).toHaveCount(0);

      await panel.getByRole("button", { name: "Notes for Intro" }).click();
      const notes = panel.getByRole("textbox", {
        name: "Speaker notes for Intro",
      });
      await notes.fill(text);
      // Written a moment after the last key, without leaving the field.
      await expect(panel.getByTestId("slide-notes-dot")).toHaveCount(1);
      await expect(notes).toHaveValue(text);

      await expect
        .poll(
          async () => {
            const saved = await getDrawing(request, drawing.id);
            const intro = (
              saved.elements as {
                id: string;
                customData?: { slideNotes?: string; slideOrder?: number };
              }[]
            ).find((element) => element.id === "intro");
            return intro?.customData?.slideNotes;
          },
          { timeout: 20000 },
        )
        .toBe(text);

      await page.reload();
      const reopened = await openSlides(page);
      await expect(reopened.getByTestId("slide-notes-dot")).toHaveCount(1);
      await reopened.getByRole("button", { name: "Notes for Intro" }).click();
      await expect(
        reopened.getByRole("textbox", { name: "Speaker notes for Intro" }),
      ).toHaveValue(text);
      // The other slides have none.
      await reopened.getByRole("button", { name: "Notes for Middle" }).click();
      await expect(
        reopened.getByRole("textbox", { name: "Speaker notes for Middle" }),
      ).toHaveValue("");
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("P opens a presenter window that shows the notes and drives the slides", async ({
    page,
    request,
  }) => {
    const elements = deck().map((element) =>
      element.id === "intro"
        ? {
            ...element,
            customData: { slideNotes: "Say hello\n<b>not bold</b>" },
          }
        : element,
    );
    const drawing = await createDrawing(request, {
      name: `DeckPresenter_${Date.now()}`,
      elements,
    });
    try {
      await page.goto(`/editor/${drawing.id}?present=1`);
      const show = page.getByRole("dialog", { name: "Presentation" });
      const counter = show.getByTestId("slide-counter");
      await expect(counter).toHaveText("1 / 3");
      const toggle = show.getByRole("button", { name: "Presenter view" });
      await expect(toggle).toHaveAttribute("aria-pressed", "false");

      const opened = page.waitForEvent("popup");
      await page.keyboard.press("p");
      const popup = await opened;
      await expect(popup.getByTestId("presenter-counter")).toHaveText("1 / 3");
      const notes = popup.getByTestId("presenter-notes");
      await expect(notes).toContainText("Say hello");
      // Notes are text: markup in them is shown, not built.
      await expect(notes).toContainText("<b>not bold</b>");
      await expect(notes.locator("b")).toHaveCount(0);
      await expect(popup.getByTestId("presenter-timer")).toHaveText(
        /^\d+:\d\d$/,
      );
      await expect(
        popup.getByRole("img", { name: "Intro", exact: true }).locator("svg"),
      ).toBeVisible();
      await expect(
        popup.getByRole("img", { name: "Next: Middle" }).locator("svg"),
      ).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      // The audience's window still shows only the slide.
      await expect(show).toBeVisible();
      await expect(show.getByTestId("presenter-notes")).toHaveCount(0);
      await expect(page.getByText("Say hello")).toHaveCount(0);

      await popup.bringToFront();
      await popup.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("2 / 3");
      await expect(popup.getByTestId("presenter-counter")).toHaveText("2 / 3");
      await expect(notes).toHaveText("No notes for this slide.");
      await popup.getByRole("button", { name: "Next", exact: true }).click();
      await expect(counter).toHaveText("3 / 3");
      await expect(
        popup.getByRole("button", { name: "Next", exact: true }),
      ).toBeDisabled();
      await popup.keyboard.press("Home");
      await expect(counter).toHaveText("1 / 3");
      await expect(notes).toContainText("Say hello");

      // Ending the presentation closes the presenter window.
      await show.getByRole("button", { name: "Exit presentation" }).click();
      await expect(show).toHaveCount(0);
      await expect.poll(() => popup.isClosed()).toBe(true);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("the print button builds a print view with one page per slide", async ({
    page,
    request,
  }) => {
    // The app asks for the print dialog through the page's own `print`,
    // called on the print frame's window, so replacing it here is enough to
    // keep the dialog away and to count the requests.
    await page.addInitScript(() => {
      const counted = window as unknown as { __printRequests: number };
      counted.__printRequests = 0;
      window.print = () => {
        counted.__printRequests += 1;
      };
    });
    const drawing = await createDrawing(request, {
      name: `DeckPrint_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await panel.getByRole("button", { name: "Print / save as PDF" }).click();

      const frame = page.locator("iframe#excalidash-print-frame");
      await expect(frame).toHaveAttribute("data-print-requested", "true", {
        timeout: 20000,
      });
      const view = page.frameLocator("iframe#excalidash-print-frame");
      await expect(view.locator(".slide-page")).toHaveCount(3);
      await expect(view.locator(".slide-page > svg")).toHaveCount(3);
      await expect(view.locator(".slide-page").nth(1)).toHaveAttribute(
        "aria-label",
        "Middle",
      );
      // Printed slides are still: the flow animation of "Middle" is left out.
      await expect(view.locator("animate, animateMotion")).toHaveCount(0);
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __printRequests: number }).__printRequests,
        ),
      ).toBe(1);
      await expect(
        panel.getByRole("button", { name: "Print / save as PDF" }),
      ).toBeEnabled();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  // Fork: a slide whose frame has `customData.slideReveal` shows its
  // elements one at a time.
  test("a slide with reveal shows its elements step by step", async ({
    page,
    request,
  }) => {
    const elements = [
      { ...frame("intro", "Intro", 0), customData: { slideReveal: true } },
      box("intro-left", "intro", 0, "#ffc9c9"),
      // Side by side with the first one: 100..400 and 450..750.
      box("intro-right", "intro", 350, "#b2f2bb"),
      frame("middle", "Middle", 1000),
      box("middle-box", "middle", 1000, "#a5d8ff"),
    ];
    const drawing = await createDrawing(request, {
      name: `DeckReveal_${Date.now()}`,
      elements,
    });
    try {
      await page.goto(`/editor/${drawing.id}?present=1`);
      const show = page.getByRole("dialog", { name: "Presentation" });
      const counter = show.getByTestId("slide-counter");
      const stage = show.getByTestId("presentation-stage");
      await expect(counter).toHaveText("1 / 2");
      await expect(stage).toHaveAttribute("data-reveal-step", "1/2");
      await expect(show.getByTestId("reveal-steps")).toBeVisible();
      await expect(show.getByRole("img", { name: "Intro" })).toBeVisible();
      // The background and the first box; the second is not drawn yet.
      await expect(
        show.getByRole("img", { name: "Intro" }).locator("svg"),
      ).toHaveCount(2);

      await page.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("1 / 2");
      await expect(stage).toHaveAttribute("data-reveal-step", "2/2");
      await expect(
        show.getByRole("img", { name: "Intro" }).locator("svg"),
      ).toHaveCount(3);

      await page.keyboard.press("ArrowRight");
      await expect(counter).toHaveText("2 / 2");
      // A slide without reveal has no steps.
      await expect(stage).not.toHaveAttribute("data-reveal-step", /.*/);
      await expect(show.getByTestId("reveal-steps")).toHaveCount(0);
      await expect(
        show.getByRole("button", { name: "Next slide" }),
      ).toBeDisabled();

      // Back into the slide: everything is there.
      await page.keyboard.press("ArrowLeft");
      await expect(counter).toHaveText("1 / 2");
      await expect(stage).toHaveAttribute("data-reveal-step", "2/2");
      await page.keyboard.press("ArrowLeft");
      await expect(counter).toHaveText("1 / 2");
      await expect(stage).toHaveAttribute("data-reveal-step", "1/2");
      await expect(
        show.getByRole("button", { name: "Previous slide" }),
      ).toBeDisabled();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("the reveal of a slide is turned on in the panel and saved", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckRevealToggle_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      const toggle = panel.getByRole("checkbox", {
        name: "Reveal Middle step by step",
      });
      await expect(toggle).not.toBeChecked();
      await toggle.check();
      await expect(toggle).toBeChecked();
      await expect
        .poll(
          async () => {
            const saved = await getDrawing(request, drawing.id);
            const middle = (
              saved.elements as {
                id: string;
                customData?: { slideReveal?: boolean };
              }[]
            ).find((element) => element.id === "middle");
            return middle?.customData?.slideReveal;
          },
          { timeout: 20000 },
        )
        .toBe(true);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("Add slide appends an empty frame to the deck", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckAdd_${Date.now()}`,
      elements: deck(),
    });
    type SavedFrame = {
      id: string;
      type: string;
      isDeleted?: boolean;
      x: number;
      width: number;
      height: number;
      name?: string | null;
      customData?: { slideOrder?: number };
    };
    const savedFrames = async () =>
      ((await getDrawing(request, drawing.id)).elements as SavedFrame[]).filter(
        (element) => element.type === "frame" && !element.isDeleted,
      );
    try {
      await page.goto(`/editor/${drawing.id}`);
      const panel = await openSlides(page);
      await expect(panel.getByTestId("slide-row")).toHaveCount(3);

      await panel.getByRole("button", { name: "Add slide" }).click();
      await expect(panel.getByTestId("slide-row")).toHaveCount(4);
      // The panel stays open, and the new slide is the last one.
      await expect(panel).toBeVisible();
      expect(await slideTitles(page)).toEqual([
        "Intro",
        "Middle",
        "Slide 3",
        "Slide 4",
      ]);

      await expect
        .poll(async () => (await savedFrames()).length, { timeout: 20000 })
        .toBe(4);
      const added = (await savedFrames()).find(
        (element) => !["intro", "middle", "unnamed"].includes(element.id),
      );
      // Right of the last slide (2000..2800), with its size and no name.
      expect(added).toMatchObject({ x: 2880, width: 800, height: 450 });
      expect(added?.name ?? null).toBeNull();
      expect(added?.customData?.slideOrder).toBe(3);
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });

  test("the deck follows edits made while presenting", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `DeckLive_${Date.now()}`,
      elements: deck(),
    });
    try {
      await page.goto(`/editor/${drawing.id}?present=1&slide=2`);
      const show = page.getByRole("dialog", { name: "Presentation" });
      const counter = show.getByTestId("slide-counter");
      await expect(counter).toHaveText("2 / 3");
      await expect(show.getByRole("img", { name: "Middle" })).toBeVisible();

      await page.waitForFunction(() =>
        Boolean((window as any).__EXCALIDASH_EXCALIDRAW_API__),
      );
      // A frame left of everything: it becomes the first slide.
      await page.evaluate(
        (added) => {
          const api = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
          api.updateScene({
            elements: [...api.getSceneElementsIncludingDeleted(), added],
          });
        },
        frame("live", "Live", -1000),
      );

      // One more slide, and the one on screen is still "Middle".
      await expect(counter).toHaveText("3 / 4");
      await expect(show.getByRole("img", { name: "Middle" })).toBeVisible();
      await page.keyboard.press("Home");
      await expect(counter).toHaveText("1 / 4");
      await expect(show.getByRole("img", { name: "Live" })).toBeVisible();

      // Deleting the slide on screen shows the one that takes its place.
      await page.evaluate(() => {
        const api = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
        api.updateScene({
          elements: api
            .getSceneElementsIncludingDeleted()
            .map((element: { id: string; version: number }) =>
              element.id === "live"
                ? { ...element, isDeleted: true, version: element.version + 1 }
                : element,
            ),
        });
      });
      await expect(counter).toHaveText("1 / 3");
      await expect(show.getByRole("img", { name: "Intro" })).toBeVisible();
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });
});

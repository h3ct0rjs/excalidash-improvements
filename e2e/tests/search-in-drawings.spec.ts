import { test, expect, type Page } from "@playwright/test";
import { createDrawing, deleteDrawing, getDrawing } from "./helpers/api";

/**
 * Fork: the dashboard search can also look at the text inside drawings.
 */

let drawingIds: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of drawingIds) await deleteDrawing(request, id).catch(() => {});
  drawingIds = [];
});

const card = (page: Page, drawingId: string) =>
  page.locator(`#drawing-card-${drawingId}`);

const textElement = (text: string) => ({
  id: `text-${Date.now()}`,
  type: "text",
  x: 100,
  y: 100,
  width: 220,
  height: 25,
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
  updated: Date.now(),
  link: null,
  locked: false,
  text,
  originalText: text,
  fontSize: 20,
  fontFamily: 5,
  textAlign: "left",
  verticalAlign: "top",
  containerId: null,
  autoResize: true,
  lineHeight: 1.25,
});

test("finds a drawing by the text inside it only when asked to", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  // The word is unique to this run, so other tests' drawings cannot match.
  const word = `budget${stamp}`;
  const withText = await createDrawing(request, {
    name: `Search_Plan_${stamp}`,
    elements: [textElement(`quarterly ${word}`)],
  });
  const without = await createDrawing(request, {
    name: `Search_Other_${stamp}`,
  });
  drawingIds.push(withText.id, without.id);

  // The text really is stored in the drawing.
  const stored = await getDrawing(request, withText.id);
  expect(JSON.stringify(stored.elements)).toContain(`quarterly ${word}`);

  await page.goto("/");
  const searchInput = page.getByPlaceholder("Search drawings...");
  await searchInput.waitFor();
  const toggle = page.getByRole("button", { name: "Search inside drawings" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  // Off: the search is by name, and neither name has the word.
  await searchInput.fill(word);
  await expect(page.getByText("No drawings found")).toBeVisible();
  await expect(card(page, withText.id)).toHaveCount(0);
  await expect(page.getByTestId("content-search-notes")).toHaveCount(0);

  // On: the drawing with the text shows up, and its card shows the text
  // that matched, under the name.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, withText.id)).toBeVisible();
  await expect(card(page, without.id)).toHaveCount(0);
  const snippet = card(page, withText.id).getByTestId(
    `content-match-${withText.id}`,
  );
  await expect(snippet).toHaveText(`quarterly ${word}`);
  await expect(snippet).toHaveAttribute("title", `quarterly ${word}`);
  // The whole search was done: nothing to say above the grid.
  await expect(page.getByTestId("content-search-notes")).toHaveCount(0);

  // The choice is remembered in this browser.
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("excalidash-dashboard-search-content"),
    ),
  ).toBe("true");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await searchInput.fill(word);
  await expect(card(page, withText.id)).toBeVisible();

  // Names are still searched with the option on; a drawing found by its
  // name has no snippet.
  await searchInput.fill(`Search_Other_${stamp}`);
  await expect(card(page, without.id)).toBeVisible();
  await expect(card(page, withText.id)).toHaveCount(0);
  await expect(page.getByTestId(`content-match-${without.id}`)).toHaveCount(0);

  // Off again: back to names only.
  await searchInput.fill(word);
  await expect(card(page, withText.id)).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, withText.id)).toHaveCount(0);
  await expect(page.getByText("No drawings found")).toBeVisible();
});

test("falls back to name matches while content searches are paused", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const word = `paused${stamp}`;
  const byName = await createDrawing(request, {
    name: `Search_${word}`,
  });
  const byText = await createDrawing(request, {
    name: `Search_Hidden_${stamp}`,
    elements: [textElement(`inside ${word}`)],
  });
  drawingIds.push(byName.id, byText.id);

  // The server's answer once a user is over the content-search limit.
  await page.route(/\/drawings\?/, async (route) => {
    if (!new URL(route.request().url()).searchParams.has("searchContent")) {
      return route.fallback();
    }
    await route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({
        error: "Rate limit exceeded",
        message: "Too many searches inside drawings",
        code: "CONTENT_SEARCH_RATE_LIMITED",
      }),
    });
  });

  await page.goto("/");
  const searchInput = page.getByPlaceholder("Search drawings...");
  await searchInput.waitFor();
  await page.getByRole("button", { name: "Search inside drawings" }).click();
  await searchInput.fill(word);

  // No error screen: the name match is listed, with a note about the pause.
  await expect(card(page, byName.id)).toBeVisible();
  await expect(card(page, byText.id)).toHaveCount(0);
  await expect(page.getByTestId("content-search-paused")).toContainText(
    "Searching inside drawings is paused for a moment",
  );

  // Leave the option off for the tests that follow in this browser context.
  await page.getByRole("button", { name: "Search inside drawings" }).click();
  await expect(page.getByTestId("content-search-notes")).toHaveCount(0);
});

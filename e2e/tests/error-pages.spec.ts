import { test, expect } from "@playwright/test";

/**
 * Fork: the wizard mark and the pixel-art error pages (404 and generic error).
 */

test.describe("Error pages", () => {
  test("an unknown address shows the 404 page with a way back", async ({
    page,
  }) => {
    await page.goto("/no-such-page/at-all");

    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(page.getByText("404 NoSuchKey")).toBeVisible();
    await expect(page.getByRole("img", { name: /large 404/ })).toBeVisible();
    await expect(page).toHaveTitle(/Page not found/);

    await page.getByRole("link", { name: "Back to the dashboard" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("the generic error page shows the wizard", async ({ page }) => {
    await page.goto("/error");

    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible();
    await expect(page.getByRole("img", { name: /wizard/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("the server being unreachable shows the error page, and retry recovers", async ({
    page,
  }) => {
    let fail = true;
    await page.route("**/api/auth/status", (route) =>
      fail ? route.fulfill({ status: 503, body: "" }) : route.continue(),
    );
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible({ timeout: 30000 });

    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toHaveCount(0);
  });

  test("the dashboard carries the wizard mark and favicon", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("svg.wizard-mark").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /ExcaliMagic/ }),
    ).toBeVisible();
    await expect(page).toHaveTitle("ExcaliMagic");
    const icon = await page.request.get("/favicon.svg");
    expect(await icon.text()).toContain("#8f6fe8");
  });
});

// Fork: the error pages follow the language setting, which starts as the
// browser's language.
test.describe("Error pages in Spanish", () => {
  test.use({ locale: "es-CO" });

  test("an unknown address shows the 404 page in Spanish", async ({ page }) => {
    await page.goto("/no-such-page/at-all");

    await expect(
      page.getByRole("heading", { name: "Página no encontrada" }),
    ).toBeVisible();
    await expect(page.getByText("404 NoSuchKey")).toBeVisible();
    await expect(page).toHaveTitle(/Página no encontrada/);
    await expect(page.getByLabel("Pausar animación")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Volver al panel" }),
    ).toBeVisible();
  });
});

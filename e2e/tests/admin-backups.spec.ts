import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import { owner } from "../fixtures/auth";
import { API_URL, getCsrfHeaders } from "./helpers/api";

// Fork: scheduled database backups on the admin page (authenticated mode).

type BackupStatus = {
  config: { enabled: boolean; schedule: string; retentionDays: number };
  nextRunAt: string | null;
  backups: { name: string; size: number }[];
};

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByPlaceholder("Search drawings...")).toBeVisible();
}

const getStatus = async (request: APIRequestContext): Promise<BackupStatus> => {
  const response = await request.get(`${API_URL}/auth/backups`);
  expect(response.status()).toBe(200);
  return response.json();
};

// Leave the shared test server as it was found: no schedule, no backup files.
async function resetBackups(request: APIRequestContext) {
  const status = await getStatus(request);
  for (const backup of status.backups) {
    await request.delete(
      `${API_URL}/auth/backups/files/${encodeURIComponent(backup.name)}`,
      { headers: await getCsrfHeaders(request) },
    );
  }
  const response = await request.put(`${API_URL}/auth/backups/config`, {
    headers: await getCsrfHeaders(request),
    data: { enabled: false, schedule: "0 3 * * *", retentionDays: 14 },
  });
  expect(response.status()).toBe(200);
}

test("an admin schedules backups, runs one, downloads it and deletes it", async ({
  page,
}) => {
  await signIn(page);
  await resetBackups(page.request);
  try {
    await page.goto("/admin");
    const card = page.getByRole("region", { name: "Database backups" });
    await expect(card.getByText("No backups are scheduled")).toBeVisible();
    await expect(card.getByText("No backups yet.")).toBeVisible();
    const save = card.getByRole("button", { name: "Save schedule" });
    await expect(save).toBeDisabled();

    // Weekly, Wednesday 02:30, kept for five days.
    await card
      .getByRole("switch", { name: "Toggle scheduled backups" })
      .click();
    await card.getByLabel("Backup frequency").selectOption("weekly");
    await card.getByLabel("Backup day").selectOption("3");
    await card.getByLabel("Backup time").fill("02:30");
    await card.getByLabel("Days to keep backups").fill("5");
    await expect(card.getByText("Unsaved")).toBeVisible();
    await save.click();
    await expect(card.getByText(/^Next backup: /)).toBeVisible();
    await expect(save).toBeDisabled();

    let status = await getStatus(page.request);
    expect(status.config).toMatchObject({
      enabled: true,
      schedule: "30 2 * * 3",
      retentionDays: 5,
    });
    expect(new Date(status.nextRunAt!).getTime()).toBeGreaterThan(Date.now());

    // The saved schedule is what the form shows after a reload.
    await page.reload();
    await expect(card.getByLabel("Backup frequency")).toHaveValue("weekly");
    await expect(card.getByLabel("Backup day")).toHaveValue("3");
    await expect(card.getByLabel("Backup time")).toHaveValue("02:30");
    await expect(card.getByLabel("Days to keep backups")).toHaveValue("5");

    // A schedule the server refuses is reported and not saved.
    await card.getByLabel("Backup frequency").selectOption("custom");
    await card.getByLabel("Cron expression").fill("* * * * *");
    await save.click();
    await expect(
      page.getByText(/at most once every five minutes/),
    ).toBeVisible();
    expect((await getStatus(page.request)).config.schedule).toBe("30 2 * * 3");

    await card.getByRole("button", { name: "Back up now" }).click();
    const list = card.getByRole("list", { name: "Stored backups" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    status = await getStatus(page.request);
    expect(status.backups).toHaveLength(1);
    const [backup] = status.backups;
    expect(backup.size).toBeGreaterThan(0);

    const downloadPromise = page.waitForEvent("download");
    await list.getByRole("link", { name: `Download ${backup.name}` }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(backup.name);
    const stream = await download.createReadStream();
    const header = await new Promise<Buffer>((resolve, reject) => {
      stream.once("data", (chunk: Buffer) => resolve(chunk));
      stream.once("error", reject);
    });
    stream.destroy();
    expect(header.subarray(0, 15).toString()).toBe("SQLite format 3");

    await list.getByRole("button", { name: `Delete ${backup.name}` }).click();
    await page
      .getByRole("button", { name: "Delete backup", exact: true })
      .click();
    await expect(card.getByText("No backups yet.")).toBeVisible();
    expect((await getStatus(page.request)).backups).toEqual([]);
  } finally {
    await resetBackups(page.request);
  }
});

test("a failed scheduled backup is shown in a banner", async ({ page }) => {
  await signIn(page);
  // A scheduled run cannot be made to fail from here, so the status the
  // server would report after one is put into its answer.
  let failed = true;
  await page.route(/\/auth\/backups$/, async (route) => {
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({
      response,
      json: failed
        ? {
            ...status,
            lastScheduledRun: {
              at: "2026-12-10T03:00:00.000Z",
              ok: false,
              trigger: "schedule",
              file: null,
              error: "ENOSPC: no space left on device",
            },
            scheduledFailureStreak: 3,
            scheduledFailureNotified: true,
          }
        : status,
    });
  });

  await page.goto("/admin");
  const card = page.getByRole("region", { name: "Database backups" });
  const banner = card.getByTestId("backup-failure-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute("role", "alert");
  await expect(banner).toContainText(
    "The last scheduled backup failed: ENOSPC: no space left on device,",
  );
  await expect(banner).toContainText(
    "3 scheduled backups in a row have failed. The admins were told by email.",
  );

  // Without a failed run there is no banner.
  failed = false;
  await page.reload();
  await expect(card.getByText("Stored backups")).toBeVisible();
  await expect(banner).toHaveCount(0);
});

import { describe, expect, it } from "vitest";
import {
  formatServerTime,
  scheduledBackupFailure,
} from "../src/pages/admin/backupSchedule";

// Fork: the banner of the backups card when a scheduled backup failed.

const failedRun = {
  at: "2026-12-10T03:00:00.000Z",
  ok: false,
  error: "ENOSPC: no space left on device",
};

describe("scheduledBackupFailure", () => {
  it("is silent when nothing failed", () => {
    expect(scheduledBackupFailure({ serverTimeZone: "UTC" })).toBeNull();
    expect(
      scheduledBackupFailure({ serverTimeZone: "UTC", lastScheduledRun: null }),
    ).toBeNull();
    expect(
      scheduledBackupFailure({
        serverTimeZone: "UTC",
        lastScheduledRun: { ...failedRun, ok: true, error: null },
        scheduledFailureStreak: 0,
      }),
    ).toBeNull();
  });

  it("says what failed and when, in the server's time zone", () => {
    const failure = scheduledBackupFailure({
      serverTimeZone: "UTC",
      lastScheduledRun: failedRun,
      scheduledFailureStreak: 1,
      scheduledFailureNotified: false,
    });
    expect(failure).toEqual({
      message: `The last scheduled backup failed: ENOSPC: no space left on device, ${formatServerTime(failedRun.at, "UTC")}`,
      detail: null,
    });
  });

  it("adds the length of the streak and whether a mail was sent", () => {
    expect(
      scheduledBackupFailure({
        serverTimeZone: "UTC",
        lastScheduledRun: failedRun,
        scheduledFailureStreak: 4,
        scheduledFailureNotified: true,
      })?.detail,
    ).toBe(
      "4 scheduled backups in a row have failed. The admins were told by email.",
    );
    expect(
      scheduledBackupFailure({
        serverTimeZone: "UTC",
        lastScheduledRun: failedRun,
        scheduledFailureStreak: 1,
        scheduledFailureNotified: true,
      })?.detail,
    ).toBe("The admins were told by email.");
  });

  it("copes with a missing or multi-line error", () => {
    expect(
      scheduledBackupFailure({
        serverTimeZone: "UTC",
        lastScheduledRun: { ...failedRun, error: null },
      })?.message,
    ).toContain("failed: unknown error, ");
    expect(
      scheduledBackupFailure({
        serverTimeZone: "UTC",
        lastScheduledRun: { ...failedRun, error: "disk\n  full" },
      })?.message,
    ).toContain("failed: disk full, ");
  });
});

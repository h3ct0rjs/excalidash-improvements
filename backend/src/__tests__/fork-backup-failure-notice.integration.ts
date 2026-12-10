import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PrismaClient } from "../generated/client";
import {
  advanceBackupFailureStreak,
  buildBackupFailureEmail,
  createBackupFailureNotifier,
  markBackupFailureNotified,
  NO_BACKUP_FAILURES,
  type BackupFailureNoticeInput,
  type BackupFailureStreak,
} from "../backups/failureNotice";
import {
  BACKUP_STATUS_FILE_NAME,
  createBackupManager,
  isBackupFileName,
  parseStoredBackupStatus,
} from "../backups/manager";
import type { Mailer, MailMessage } from "../mail/mailer";
import { getTestPrisma, setupTestDb } from "./testUtils";

// Fork: notice when a scheduled backup fails.

describe("backup failure streak", () => {
  // Runs the outcomes in order; `mailWorks` says whether a notice gets out.
  const play = (outcomes: boolean[], mailWorks = true) => {
    let streak: BackupFailureStreak = NO_BACKUP_FAILURES;
    const notices: number[] = [];
    const attempts: number[] = [];
    outcomes.forEach((ok, index) => {
      const next = advanceBackupFailureStreak(streak, ok);
      streak = next.streak;
      if (next.notify) {
        attempts.push(index);
        if (mailWorks) {
          notices.push(index);
          streak = markBackupFailureNotified(streak);
        }
      }
    });
    return { streak, notices, attempts };
  };

  it("sends one notice for a run of failures", () => {
    const { streak, notices } = play([false, false, false, false]);
    expect(notices).toEqual([0]);
    expect(streak).toEqual({ failures: 4, notified: true });
  });

  it("sends nothing while backups succeed", () => {
    const { streak, notices } = play([true, true, true]);
    expect(notices).toEqual([]);
    expect(streak).toEqual({ failures: 0, notified: false });
  });

  it("announces a new streak after a success", () => {
    const { streak, notices } = play([
      false,
      false,
      true,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(notices).toEqual([0, 4, 7]);
    expect(streak).toEqual({ failures: 1, notified: true });
  });

  it("keeps trying while no notice could be delivered", () => {
    const { streak, notices, attempts } = play([false, false, false], false);
    expect(notices).toEqual([]);
    expect(attempts).toEqual([0, 1, 2]);
    expect(streak).toEqual({ failures: 3, notified: false });
  });

  it("does not mark a notice without a failure", () => {
    expect(markBackupFailureNotified(NO_BACKUP_FAILURES)).toEqual(
      NO_BACKUP_FAILURES,
    );
  });
});

describe("backup failure mail", () => {
  it("says what failed and when, with the error escaped in HTML", () => {
    const mail = buildBackupFailureEmail({
      at: "2026-12-10T03:00:00.000Z",
      error: "ENOSPC: no space left\n  on <device>",
      adminUrl: "https://draw.example.test/admin",
    });
    expect(mail.subject).toMatch(/scheduled backup failed/);
    expect(mail.text).toContain("2026-12-10T03:00:00.000Z");
    expect(mail.text).toContain("ENOSPC: no space left on <device>");
    expect(mail.text).toContain("https://draw.example.test/admin");
    expect(mail.html).toContain("on &lt;device&gt;");
    expect(mail.html).not.toContain("<device>");
  });

  it("leaves the link out when the address is not known", () => {
    const mail = buildBackupFailureEmail({ at: "now", error: "" });
    expect(mail.text).toContain("unknown error");
    expect(mail.text).not.toContain("Admin page");
    expect(mail.html).not.toContain("<a ");
  });
});

describe("stored backup status", () => {
  it("reads what it wrote and nothing else", () => {
    const run = {
      at: "2026-12-10T03:00:00.000Z",
      ok: false,
      trigger: "schedule",
      file: null,
      error: "disk full",
    };
    const stored = {
      lastScheduledRun: run,
      streak: { failures: 2, notified: true },
    };
    expect(parseStoredBackupStatus(JSON.stringify(stored))).toEqual(stored);
    expect(
      parseStoredBackupStatus(
        JSON.stringify({
          lastScheduledRun: null,
          streak: { failures: 0, notified: false },
        }),
      ),
    ).toEqual({
      lastScheduledRun: null,
      streak: { failures: 0, notified: false },
    });
    for (const bad of [
      "",
      "not json",
      "[]",
      "null",
      JSON.stringify({ lastScheduledRun: run }),
      JSON.stringify({ ...stored, streak: { failures: -1, notified: true } }),
      JSON.stringify({ ...stored, streak: { failures: 1, notified: "yes" } }),
      JSON.stringify({ ...stored, lastScheduledRun: { ...run, ok: "no" } }),
    ]) {
      expect(parseStoredBackupStatus(bad)).toBeNull();
    }
  });

  it("is not a backup file", () => {
    expect(isBackupFileName(BACKUP_STATUS_FILE_NAME)).toBe(false);
    expect(/^excalidash-sqlite-.*\.db$/.test(BACKUP_STATUS_FILE_NAME)).toBe(
      false,
    );
  });
});

describe("Fork: scheduled backup failures", () => {
  let prisma: PrismaClient;
  const directories: string[] = [];

  const temporaryDirectory = () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "excalidash-backup-notice-"),
    );
    directories.push(directory);
    return directory;
  };

  // A manager whose backups succeed or fail as the test says.
  const createManager = (backupDir: string, mailWorks = true) => {
    const state = { fail: null as string | null, made: 0 };
    const notices: BackupFailureNoticeInput[] = [];
    const manager = createBackupManager({
      prisma,
      databaseUrl: "file:./notice-test.db",
      backupDir,
      env: { schedule: null, retentionDays: 14 },
      createBackup: async () => {
        if (state.fail) throw new Error(state.fail);
        state.made += 1;
        return path.join(backupDir, `excalidash-sqlite-test-${state.made}.db`);
      },
      notifyFailure: async (input) => {
        notices.push(input);
        return mailWorks;
      },
    });
    return { manager, state, notices };
  };

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
  }, 120000);

  afterAll(async () => {
    await prisma.$disconnect();
    for (const directory of directories) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports the last scheduled run and notifies once per streak", async () => {
    const { manager, state, notices } = createManager(temporaryDirectory());
    let status = await manager.getStatus();
    expect(status.lastScheduledRun).toBeNull();
    expect(status.scheduledFailureStreak).toBe(0);

    state.fail = "disk full";
    await manager.runScheduled();
    await manager.runScheduled();
    await manager.runScheduled();
    status = await manager.getStatus();
    expect(status.lastScheduledRun).toMatchObject({
      ok: false,
      trigger: "schedule",
      error: "disk full",
    });
    expect(status.scheduledFailureStreak).toBe(3);
    expect(status.scheduledFailureNotified).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ error: "disk full" });
    expect(Number.isNaN(Date.parse(notices[0].at))).toBe(false);

    state.fail = null;
    await manager.runScheduled();
    status = await manager.getStatus();
    expect(status.lastScheduledRun).toMatchObject({ ok: true });
    expect(status.scheduledFailureStreak).toBe(0);
    expect(status.scheduledFailureNotified).toBe(false);
    expect(notices).toHaveLength(1);

    state.fail = "read-only file system";
    await manager.runScheduled();
    expect(notices).toHaveLength(2);
    expect(notices[1]).toMatchObject({ error: "read-only file system" });
  });

  it("leaves the streak alone for a manual backup", async () => {
    const { manager, state, notices } = createManager(temporaryDirectory());
    state.fail = "disk full";
    await manager.runScheduled();
    // A manual failure is answered to the admin who started it.
    const manualFailure = await manager.runNow();
    expect(manualFailure).toMatchObject({ ok: false, trigger: "manual" });
    state.fail = null;
    const manual = await manager.runNow();
    expect(manual).toMatchObject({ ok: true, trigger: "manual" });
    const status = await manager.getStatus();
    expect(status.lastRun).toMatchObject({ ok: true, trigger: "manual" });
    // The schedule itself has not worked since.
    expect(status.lastScheduledRun).toMatchObject({
      ok: false,
      trigger: "schedule",
    });
    expect(status.scheduledFailureStreak).toBe(1);
    expect(notices).toHaveLength(1);
  });

  it("tries again at the next failure when no notice got out", async () => {
    const { manager, state, notices } = createManager(
      temporaryDirectory(),
      false,
    );
    state.fail = "disk full";
    await manager.runScheduled();
    await manager.runScheduled();
    expect(notices).toHaveLength(2);
    const status = await manager.getStatus();
    expect(status.scheduledFailureStreak).toBe(2);
    expect(status.scheduledFailureNotified).toBe(false);
  });

  it("remembers the failure and the notice across a restart", async () => {
    const directory = temporaryDirectory();
    const first = createManager(directory);
    first.state.fail = "disk full";
    await first.manager.runScheduled();
    expect(first.notices).toHaveLength(1);
    expect(fs.existsSync(path.join(directory, BACKUP_STATUS_FILE_NAME))).toBe(
      true,
    );
    // Neither listed as a backup nor reachable as one.
    expect((await first.manager.getStatus()).backups).toEqual([]);
    expect(
      await first.manager.resolveBackupPath(BACKUP_STATUS_FILE_NAME),
    ).toBeNull();

    const second = createManager(directory);
    const restored = await second.manager.getStatus();
    expect(restored.lastScheduledRun).toMatchObject({
      ok: false,
      error: "disk full",
    });
    expect(restored.scheduledFailureStreak).toBe(1);
    second.state.fail = "disk full";
    await second.manager.runScheduled();
    // Still the same streak: no second mail.
    expect(second.notices).toHaveLength(0);
    expect((await second.manager.getStatus()).scheduledFailureStreak).toBe(2);
  });

  it("ignores a damaged status file", async () => {
    const directory = temporaryDirectory();
    fs.writeFileSync(path.join(directory, BACKUP_STATUS_FILE_NAME), "{oops");
    const { manager, state, notices } = createManager(directory);
    expect((await manager.getStatus()).lastScheduledRun).toBeNull();
    state.fail = "disk full";
    await manager.runScheduled();
    expect(notices).toHaveLength(1);
  });

  it("mails the active admins only, and nobody without a transport", async () => {
    const stamp = Date.now();
    const user = (email: string, role: string, isActive = true) =>
      prisma.user.create({
        data: { email, passwordHash: "x", name: email, role, isActive },
      });
    await user(`admin-a-${stamp}@test.local`, "ADMIN");
    await user(`admin-b-${stamp}@test.local`, "ADMIN");
    await user(`admin-off-${stamp}@test.local`, "ADMIN", false);
    await user(`member-${stamp}@test.local`, "USER");
    await user(`bootstrap-${stamp}@excalidash.local`, "ADMIN");

    const sent: MailMessage[] = [];
    const mailer: Mailer = {
      enabled: true,
      async send(message) {
        sent.push(message);
        return message.to.startsWith("admin-b")
          ? { delivered: false, reason: "mailbox full" }
          : { delivered: true, id: null };
      },
    };
    const input = { at: "2026-12-10T03:00:00.000Z", error: "disk full" };
    const notify = createBackupFailureNotifier({ prisma, mailer });
    expect(await notify(input)).toBe(true);
    const recipients = sent.map((message) => message.to);
    expect(recipients).toContain(`admin-a-${stamp}@test.local`);
    expect(recipients).toContain(`admin-b-${stamp}@test.local`);
    expect(recipients).not.toContain(`admin-off-${stamp}@test.local`);
    expect(recipients).not.toContain(`member-${stamp}@test.local`);
    expect(recipients.some((to) => to.endsWith("@excalidash.local"))).toBe(
      false,
    );
    expect(sent[0].subject).toMatch(/scheduled backup failed/);
    expect(sent[0].text).toContain("disk full");

    // Nothing delivered counts as not notified.
    const failing: Mailer = {
      enabled: true,
      send: async () => ({ delivered: false, reason: "smtp down" }),
    };
    expect(
      await createBackupFailureNotifier({ prisma, mailer: failing })(input),
    ).toBe(false);

    const disabledCalls: MailMessage[] = [];
    const disabled: Mailer = {
      enabled: false,
      async send(message) {
        disabledCalls.push(message);
        return { delivered: false, reason: "off" };
      },
    };
    expect(
      await createBackupFailureNotifier({ prisma, mailer: disabled })(input),
    ).toBe(false);
    expect(disabledCalls).toEqual([]);
  });
});

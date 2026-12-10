import fs from "fs";
import path from "path";
import type { PrismaClient } from "../generated/client";
import {
  createSqliteBackup,
  cronMatches,
  isSqliteDatabaseUrl,
  parseCronSchedule,
} from "./scheduler";
import {
  advanceBackupFailureStreak,
  createDefaultBackupFailureNotifier,
  markBackupFailureNotified,
  NO_BACKUP_FAILURES,
  type BackupFailureNotifier,
  type BackupFailureStreak,
} from "./failureNotice";

// Fork: scheduled backups that an admin can change at runtime. The schedule
// from the environment (BACKUP_SCHEDULE, BACKUP_RETENTION_DAYS) stays the
// default; values saved from the admin page take over once they exist.

type ParsedCron = ReturnType<typeof parseCronSchedule>;

export type BackupEnvDefaults = {
  schedule: string | null;
  retentionDays: number;
};

export type StoredBackupSettings = {
  backupScheduleEnabled: boolean | null;
  backupScheduleCron: string | null;
  backupRetentionDays: number | null;
};

export type BackupSettings = {
  enabled: boolean;
  schedule: string;
  retentionDays: number;
  source: "environment" | "admin";
};

export type BackupFile = { name: string; size: number; createdAt: string };

export type BackupRun = {
  at: string;
  ok: boolean;
  trigger: "schedule" | "manual";
  file: string | null;
  error: string | null;
};

// Fork: how the scheduled backups are doing. Kept in a small file next to the
// backups, so a failure is still shown (and not mailed again) after a
// restart. It does not match the backup file pattern, so it is never listed,
// served, deleted from the page or pruned.
export const BACKUP_STATUS_FILE_NAME = "excalidash-backup-status.json";

type StoredBackupStatus = {
  lastScheduledRun: BackupRun | null;
  streak: BackupFailureStreak;
};

const isBackupRun = (value: unknown): value is BackupRun => {
  if (typeof value !== "object" || value === null) return false;
  const run = value as Record<string, unknown>;
  return (
    typeof run.at === "string" &&
    typeof run.ok === "boolean" &&
    (run.trigger === "schedule" || run.trigger === "manual") &&
    (run.file === null || typeof run.file === "string") &&
    (run.error === null || typeof run.error === "string")
  );
};

/** The stored status, or null when the text is not one this version wrote. */
export const parseStoredBackupStatus = (
  raw: string,
): StoredBackupStatus | null => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { lastScheduledRun, streak } = data as Record<string, unknown>;
  if (lastScheduledRun !== null && !isBackupRun(lastScheduledRun)) return null;
  const { failures, notified } = (streak ?? {}) as Record<string, unknown>;
  if (
    typeof failures !== "number" ||
    !Number.isInteger(failures) ||
    failures < 0 ||
    typeof notified !== "boolean"
  ) {
    return null;
  }
  return {
    lastScheduledRun: lastScheduledRun as BackupRun | null,
    streak: { failures, notified },
  };
};

export const DEFAULT_BACKUP_SCHEDULE = "0 3 * * *";
export const MAX_BACKUP_RETENTION_DAYS = 3650;

// Files this feature lists, serves and deletes. Anything else in the backup
// directory (a hand-made copy, a `.partial` file) is left alone.
const BACKUP_FILE_PATTERN = /^excalidash-sqlite-[0-9A-Za-z-]+\.db$/;

export const isBackupFileName = (name: string): boolean =>
  BACKUP_FILE_PATTERN.test(name);

export const resolveBackupSettings = (
  env: BackupEnvDefaults,
  stored: StoredBackupSettings | null,
): BackupSettings => {
  const envRetention =
    Number.isFinite(env.retentionDays) && env.retentionDays >= 0
      ? Math.floor(env.retentionDays)
      : 14;
  if (
    !stored ||
    stored.backupScheduleEnabled === null ||
    stored.backupScheduleEnabled === undefined
  ) {
    return {
      enabled: Boolean(env.schedule),
      schedule: env.schedule || DEFAULT_BACKUP_SCHEDULE,
      retentionDays: envRetention,
      source: "environment",
    };
  }
  return {
    enabled: stored.backupScheduleEnabled,
    schedule:
      stored.backupScheduleCron || env.schedule || DEFAULT_BACKUP_SCHEDULE,
    retentionDays: stored.backupRetentionDays ?? envRetention,
    source: "admin",
  };
};

// A full copy of the database is not cheap, so a schedule set from the admin
// page may fire at most once every five minutes.
export const validateBackupSchedule = (raw: string): string | null => {
  let cron: ParsedCron;
  try {
    cron = parseCronSchedule(raw);
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid cron expression";
  }
  if (cron.seconds.size > 1 || cron.minutes.size > 12) {
    return "Backups can run at most once every five minutes";
  }
  const minutes = [...cron.minutes].sort((a, b) => a - b);
  for (let i = 1; i < minutes.length; i += 1) {
    if (minutes[i] - minutes[i - 1] < 5) {
      return "Backups can run at most once every five minutes";
    }
  }
  if (minutes.length > 1 && minutes[0] + 60 - minutes[minutes.length - 1] < 5) {
    return "Backups can run at most once every five minutes";
  }
  return null;
};

const NEXT_RUN_SEARCH_DAYS = 366;

export const nextCronRun = (cron: ParsedCron, from: Date): Date | null => {
  const seconds = [...cron.seconds].sort((a, b) => a - b);
  const minute = new Date(from);
  minute.setSeconds(0, 0);
  const limit = from.getTime() + NEXT_RUN_SEARCH_DAYS * 24 * 60 * 60 * 1000;
  while (minute.getTime() <= limit) {
    for (const second of seconds) {
      const candidate = new Date(minute.getTime() + second * 1000);
      if (candidate > from && cronMatches(cron, candidate)) return candidate;
    }
    minute.setTime(minute.getTime() + 60_000);
  }
  return null;
};

type BackupManagerOptions = {
  prisma: PrismaClient;
  databaseUrl?: string;
  backupDir: string;
  env: BackupEnvDefaults;
  /** Fork: makes the copy; the tests replace it. */
  createBackup?: typeof createSqliteBackup;
  /**
   * Fork: tells the admins that a scheduled backup failed. Defaults to an
   * email through the configured mail transport.
   */
  notifyFailure?: BackupFailureNotifier;
};

export const createBackupManager = (options: BackupManagerOptions) => {
  const supported = isSqliteDatabaseUrl(options.databaseUrl);
  let settings = resolveBackupSettings(options.env, null);
  let cron: ParsedCron | null = null;
  let interval: NodeJS.Timeout | null = null;
  let lastRunKey: string | null = null;
  let running = false;
  let lastRun: BackupRun | null = null;
  // Fork: the last run the schedule started, and the failures in a row.
  let lastScheduledRun: BackupRun | null = null;
  let failureStreak: BackupFailureStreak = NO_BACKUP_FAILURES;
  let storedStatusLoaded = false;
  const createBackup = options.createBackup ?? createSqliteBackup;
  const notifyFailure =
    options.notifyFailure ?? createDefaultBackupFailureNotifier(options.prisma);
  const statusFilePath = path.join(options.backupDir, BACKUP_STATUS_FILE_NAME);

  const loadStoredStatus = async () => {
    if (storedStatusLoaded) return;
    storedStatusLoaded = true;
    try {
      const stored = parseStoredBackupStatus(
        await fs.promises.readFile(statusFilePath, "utf8"),
      );
      // A run of this process is newer than anything on disk.
      if (stored && !lastScheduledRun) {
        lastScheduledRun = stored.lastScheduledRun;
        failureStreak = stored.streak;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("[backup] Could not read the backup status:", error);
      }
    }
  };

  // Best effort: the disk that fails the backup may fail this too, and the
  // status in memory is still served.
  const saveStoredStatus = async () => {
    try {
      await fs.promises.mkdir(options.backupDir, {
        recursive: true,
        mode: 0o700,
      });
      const temporary = `${statusFilePath}.tmp`;
      const status: StoredBackupStatus = {
        lastScheduledRun,
        streak: failureStreak,
      };
      await fs.promises.writeFile(temporary, JSON.stringify(status), {
        mode: 0o600,
      });
      await fs.promises.rename(temporary, statusFilePath);
    } catch (error) {
      console.error("[backup] Could not save the backup status:", error);
    }
  };

  const recordScheduledRun = async (result: BackupRun) => {
    await loadStoredStatus();
    lastScheduledRun = result;
    const next = advanceBackupFailureStreak(failureStreak, result.ok);
    failureStreak = next.streak;
    if (next.notify) {
      try {
        const delivered = await notifyFailure({
          at: result.at,
          error: result.error ?? "Backup failed",
        });
        if (delivered) failureStreak = markBackupFailureNotified(failureStreak);
      } catch (error) {
        console.error("[backup] Could not send the failure notice:", error);
      }
    }
    await saveStoredStatus();
  };

  const applySettings = (next: BackupSettings) => {
    settings = next;
    cron = null;
    if (!next.enabled) return;
    try {
      cron = parseCronSchedule(next.schedule);
    } catch (error) {
      console.error(
        "[backup] Invalid backup schedule; scheduled backups disabled:",
        error,
      );
    }
  };

  const loadSettings = async () => {
    let stored: StoredBackupSettings | null = null;
    try {
      stored = await options.prisma.systemConfig.findUnique({
        where: { id: "default" },
        select: {
          backupScheduleEnabled: true,
          backupScheduleCron: true,
          backupRetentionDays: true,
        },
      });
    } catch (error) {
      console.error("[backup] Could not read saved backup settings:", error);
    }
    applySettings(resolveBackupSettings(options.env, stored));
    return settings;
  };

  const run = async (trigger: BackupRun["trigger"]): Promise<BackupRun> => {
    if (running) throw new Error("A backup is already running");
    running = true;
    const at = new Date().toISOString();
    try {
      const target = await createBackup({
        prisma: options.prisma,
        databaseUrl: options.databaseUrl,
        backupDir: options.backupDir,
        retentionDays: settings.retentionDays,
      });
      lastRun = {
        at,
        ok: target !== null,
        trigger,
        file: target ? path.basename(target) : null,
        error: target ? null : "Backups need a SQLite database",
      };
    } catch (error) {
      console.error(`[backup] ${trigger} backup failed:`, error);
      lastRun = {
        at,
        ok: false,
        trigger,
        file: null,
        error: error instanceof Error ? error.message : "Backup failed",
      };
    } finally {
      running = false;
    }
    const result = lastRun;
    // Fork: only the schedule's own runs count; "Back up now" answers the
    // admin who clicked it directly.
    if (trigger === "schedule") await recordScheduledRun(result);
    return result;
  };

  const tick = async () => {
    if (!cron || running) return;
    const now = new Date();
    if (!cronMatches(cron, now)) return;
    const runKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}-${now.getSeconds()}`;
    if (runKey === lastRunKey) return;
    lastRunKey = runKey;
    await run("schedule");
  };

  const start = async () => {
    await loadSettings();
    if (supported) await loadStoredStatus();
    if (!supported) {
      if (settings.enabled) {
        console.warn(
          "[backup] Scheduled backups currently support SQLite file: DATABASE_URL values only.",
        );
      }
      return;
    }
    if (!interval) {
      interval = setInterval(() => void tick(), 1000);
      interval.unref();
    }
    console.log(
      settings.enabled
        ? `[backup] Scheduled SQLite backups enabled (${settings.schedule}, ${settings.source}) -> ${options.backupDir}`
        : "[backup] Scheduled SQLite backups are off",
    );
  };

  const stop = () => {
    if (interval) clearInterval(interval);
    interval = null;
  };

  const listBackups = async (): Promise<BackupFile[]> => {
    let names: string[];
    try {
      names = await fs.promises.readdir(options.backupDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const files = await Promise.all(
      names.filter(isBackupFileName).map(async (name) => {
        try {
          const stat = await fs.promises.stat(
            path.join(options.backupDir, name),
          );
          if (!stat.isFile()) return null;
          return {
            name,
            size: stat.size,
            createdAt: stat.mtime.toISOString(),
          };
        } catch {
          return null;
        }
      }),
    );
    return files
      .filter((file): file is BackupFile => file !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  // Only names matching the backup pattern resolve, so a request can never
  // reach outside the backup directory.
  const resolveBackupPath = async (name: string): Promise<string | null> => {
    if (!isBackupFileName(name)) return null;
    const filePath = path.join(options.backupDir, name);
    try {
      const stat = await fs.promises.lstat(filePath);
      return stat.isFile() ? filePath : null;
    } catch {
      return null;
    }
  };

  const deleteBackup = async (name: string): Promise<boolean> => {
    const filePath = await resolveBackupPath(name);
    if (!filePath) return false;
    await fs.promises.unlink(filePath);
    return true;
  };

  const getStatus = async () => {
    const now = new Date();
    if (supported) await loadStoredStatus();
    return {
      supported,
      config: settings,
      directory: options.backupDir,
      serverTime: now.toISOString(),
      serverTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      serverUtcOffsetMinutes: -now.getTimezoneOffset(),
      nextRunAt:
        supported && cron
          ? (nextCronRun(cron, now)?.toISOString() ?? null)
          : null,
      running,
      lastRun,
      // Fork: additions for the failure banner of the admin page.
      lastScheduledRun,
      scheduledFailureStreak: failureStreak.failures,
      scheduledFailureNotified: failureStreak.notified,
      backups: supported ? await listBackups() : [],
    };
  };

  return {
    supported,
    start,
    stop,
    loadSettings,
    runNow: () => run("manual"),
    /** What the timer does when the schedule is due. */
    runScheduled: () => run("schedule"),
    isRunning: () => running,
    getStatus,
    resolveBackupPath,
    deleteBackup,
  };
};

export type BackupManager = ReturnType<typeof createBackupManager>;

let activeManager: BackupManager | null = null;

export const setBackupManager = (manager: BackupManager | null) => {
  activeManager = manager;
};

export const getBackupManager = (): BackupManager | null => activeManager;

// Fork: the scheduled-backup form on the admin page. The server stores a cron
// expression; the form offers the common cases and keeps anything else as a
// custom expression.

export type BackupFrequency =
  "hourly" | "every6h" | "every12h" | "daily" | "weekly" | "custom";

export type BackupScheduleForm = {
  frequency: BackupFrequency;
  /** HH:MM, in the server's time zone. Used by daily and weekly. */
  time: string;
  /** 0 (Sunday) to 6 (Saturday). Used by weekly. */
  weekday: number;
  custom: string;
};

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const pad = (value: number) => String(value).padStart(2, "0");

const parseTime = (time: string): [number, number] => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hour = match ? Number(match[1]) : 3;
  const minute = match ? Number(match[2]) : 0;
  return hour > 23 || minute > 59 ? [3, 0] : [hour, minute];
};

export const formToCron = (form: BackupScheduleForm): string => {
  const [hour, minute] = parseTime(form.time);
  switch (form.frequency) {
    case "hourly":
      return "0 * * * *";
    case "every6h":
      return "0 */6 * * *";
    case "every12h":
      return "0 */12 * * *";
    case "daily":
      return `${minute} ${hour} * * *`;
    case "weekly":
      return `${minute} ${hour} * * ${form.weekday}`;
    default:
      return form.custom.trim();
  }
};

const isInt = (value: string, max: number) =>
  /^\d{1,2}$/.test(value) && Number(value) <= max;

export const cronToForm = (cron: string): BackupScheduleForm => {
  const base: BackupScheduleForm = {
    frequency: "custom",
    time: "03:00",
    weekday: 0,
    custom: cron.trim(),
  };
  let fields = cron.trim().split(/\s+/);
  // The server also accepts a leading seconds field.
  if (fields.length === 6 && fields[0] === "0") fields = fields.slice(1);
  if (fields.length !== 5) return base;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  if (dayOfMonth !== "*" || month !== "*") return base;
  if (dayOfWeek === "*" && minute === "0") {
    if (hour === "*") return { ...base, frequency: "hourly" };
    if (hour === "*/6") return { ...base, frequency: "every6h" };
    if (hour === "*/12") return { ...base, frequency: "every12h" };
  }
  if (!isInt(minute, 59) || !isInt(hour, 23)) return base;
  const time = `${pad(Number(hour))}:${pad(Number(minute))}`;
  if (dayOfWeek === "*") return { ...base, frequency: "daily", time };
  if (isInt(dayOfWeek, 7)) {
    return {
      ...base,
      frequency: "weekly",
      time,
      weekday: Number(dayOfWeek) % 7,
    };
  }
  return base;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
};

/** A server timestamp shown in the server's own time zone. */
export const formatServerTime = (iso: string, timeZone: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  };
  try {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(
      date,
    );
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }
};

/**
 * What the failure banner of the backups card says, or null when the last
 * scheduled backup worked (or none has run, or the server does not say).
 */
export const scheduledBackupFailure = (status: {
  serverTimeZone: string;
  lastScheduledRun?: { at: string; ok: boolean; error: string | null } | null;
  scheduledFailureStreak?: number;
  scheduledFailureNotified?: boolean;
}): { message: string; detail: string | null } | null => {
  const run = status.lastScheduledRun;
  if (!run || run.ok) return null;
  const reason =
    (run.error ?? "").replace(/\s+/g, " ").trim() || "unknown error";
  const streak = status.scheduledFailureStreak ?? 1;
  const details = [
    ...(streak > 1
      ? [`${streak} scheduled backups in a row have failed.`]
      : []),
    ...(status.scheduledFailureNotified
      ? ["The admins were told by email."]
      : []),
  ];
  return {
    message: `The last scheduled backup failed: ${reason}, ${formatServerTime(run.at, status.serverTimeZone)}`,
    detail: details.length > 0 ? details.join(" ") : null,
  };
};

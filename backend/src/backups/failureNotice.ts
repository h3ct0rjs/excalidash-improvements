// Fork: notice when a scheduled backup fails. One email per run of failures
// (not one per attempt) goes to the active admins, when mail is configured.
import type { PrismaClient } from "../generated/client";
import type { Mailer } from "../mail/mailer";
import { APP_NAME } from "../mail/appName";

export type BackupFailureStreak = {
  /** Scheduled backups that failed in a row; 0 after a success. */
  failures: number;
  /** A notice for this run of failures has been delivered. */
  notified: boolean;
};

export const NO_BACKUP_FAILURES: BackupFailureStreak = {
  failures: 0,
  notified: false,
};

/**
 * The streak after a scheduled run, and whether a notice is due. A notice is
 * due on every failure until one has been delivered (see
 * `markBackupFailureNotified`), so an outage of the mail server delays the
 * notice instead of losing it. A success ends the streak: the next failure
 * is announced again.
 */
export const advanceBackupFailureStreak = (
  streak: BackupFailureStreak,
  ok: boolean,
): { streak: BackupFailureStreak; notify: boolean } => {
  if (ok) return { streak: NO_BACKUP_FAILURES, notify: false };
  return {
    streak: { failures: streak.failures + 1, notified: streak.notified },
    notify: !streak.notified,
  };
};

export const markBackupFailureNotified = (
  streak: BackupFailureStreak,
): BackupFailureStreak =>
  streak.failures > 0 ? { ...streak, notified: true } : streak;

export type BackupFailureNoticeInput = {
  /** ISO time of the failed run. */
  at: string;
  error: string;
  /** Where an admin can look at it; left out of the mail when unknown. */
  adminUrl?: string | null;
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// The error comes from the file system or the database driver; keep the mail
// to one readable line of it.
const oneLine = (value: string) =>
  value.replace(/\s+/g, " ").trim().slice(0, 500) || "unknown error";

export const buildBackupFailureEmail = ({
  at,
  error,
  adminUrl,
}: BackupFailureNoticeInput) => {
  const reason = oneLine(error);
  const subject = `${APP_NAME}: the scheduled backup failed`;
  const text = [
    `The scheduled database backup of ${APP_NAME} failed.`,
    "",
    `Time: ${at}`,
    `Error: ${reason}`,
    "",
    "No further mail is sent while the backups keep failing. You get a new one if a backup succeeds and a later one fails.",
    ...(adminUrl
      ? ["", `Backups are managed on the Admin page: ${adminUrl}`]
      : []),
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f8f9fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1e1e1e">
    <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:8px;padding:32px">
      <h1 style="margin:0 0 16px;font-size:20px">The scheduled backup failed</h1>
      <p style="margin:0 0 16px;line-height:1.5">The scheduled database backup of ${escapeHtml(APP_NAME)} failed.</p>
      <p style="margin:0 0 16px;line-height:1.5"><strong>Time:</strong> ${escapeHtml(at)}<br><strong>Error:</strong> <span style="word-break:break-word">${escapeHtml(reason)}</span></p>
      <p style="margin:0;line-height:1.5;font-size:14px;color:#868e96">No further mail is sent while the backups keep failing. You get a new one if a backup succeeds and a later one fails.${
        adminUrl
          ? `<br><br>Backups are managed on the <a href="${escapeHtml(adminUrl)}">Admin page</a>.`
          : ""
      }</p>
    </div>
  </body>
</html>`;
  return { subject, text, html };
};

/** Sends the notice; resolves to true when at least one admin received it. */
export type BackupFailureNotifier = (
  input: BackupFailureNoticeInput,
) => Promise<boolean>;

export const createBackupFailureNotifier = ({
  prisma,
  mailer,
  adminUrl,
}: {
  prisma: PrismaClient;
  mailer: Mailer;
  adminUrl?: string | null;
}): BackupFailureNotifier => {
  return async (input) => {
    // Same check as the password-reset mail: no transport, no mail.
    if (!mailer.enabled) return false;
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { email: true },
    });
    const message = buildBackupFailureEmail({ adminUrl, ...input });
    let delivered = false;
    for (const admin of admins) {
      // The built-in bootstrap account has a placeholder address.
      if (!admin.email || admin.email.endsWith("@excalidash.local")) continue;
      const result = await mailer.send({ to: admin.email, ...message });
      if (result.delivered) {
        delivered = true;
      } else if ("reason" in result) {
        console.error(
          `[backup] Could not send the failure notice: ${result.reason}`,
        );
      }
    }
    return delivered;
  };
};

/**
 * The notifier the server uses: the mail transport from the configuration
 * (the one the password-reset mail uses), built on first use.
 */
export const createDefaultBackupFailureNotifier = (
  prisma: PrismaClient,
): BackupFailureNotifier => {
  let notifier: BackupFailureNotifier | null = null;
  return async (input) => {
    if (!notifier) {
      const { config } = await import("../config");
      const { createMailerFromConfig } = await import("../mail/resendMailer");
      // FRONTEND_URL may list several origins; the first is the public one.
      const origin = config.frontendUrl?.split(",")[0]?.trim();
      notifier = createBackupFailureNotifier({
        prisma,
        mailer: createMailerFromConfig(config.mail),
        adminUrl: origin ? `${origin.replace(/\/+$/, "")}/admin` : null,
      });
    }
    return notifier(input);
  };
};

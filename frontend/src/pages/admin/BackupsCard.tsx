import React, { useState } from "react";
import { AlertTriangle, DatabaseBackup, Download, Trash2 } from "lucide-react";
import { ConfirmModal } from "../../components/ConfirmModal";
import { PlayfulSwitch } from "../../components/PlayfulSwitch";
import {
  SettingsCard,
  SettingsRow,
  SettingsSectionHeader,
  settingsButtonClass,
  settingsPrimaryButtonClass,
  settingsSelectClass,
} from "../settings/SettingsRow";
import {
  formatBytes,
  formatServerTime,
  scheduledBackupFailure,
  WEEKDAYS,
  type BackupFrequency,
} from "./backupSchedule";
import type { BackupSettingsState } from "./useBackupSettings";

// Fork: scheduled database backups, configured by an admin.

const FREQUENCIES: { value: BackupFrequency; label: string }[] = [
  { value: "hourly", label: "Every hour" },
  { value: "every6h", label: "Every 6 hours" },
  { value: "every12h", label: "Every 12 hours" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "custom", label: "Custom (cron)" },
];

const hintClass = "text-xs font-bold text-slate-400 dark:text-neutral-500";

export const BackupsCard: React.FC<{ backups: BackupSettingsState }> = ({
  backups,
}) => {
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const { status, form } = backups;
  if (!status) return null;

  const zone = status.serverTimeZone;
  // Fork: nobody looks at this page every day, so a failed run is loud.
  const scheduledFailure = scheduledBackupFailure(status);
  const usesTime = form.frequency === "daily" || form.frequency === "weekly";
  const scheduleDescription = () => {
    if (!status.config.enabled) return "No backups are scheduled";
    if (!status.nextRunAt) return "No upcoming run for this schedule";
    return `Next backup: ${formatServerTime(status.nextRunAt, zone)} (${zone})`;
  };

  return (
    <section className="mb-6" aria-label="Database backups">
      <SettingsSectionHeader
        icon={<DatabaseBackup size={20} />}
        tileClassName="border-black bg-sky-400 text-black dark:border-neutral-700 dark:bg-sky-400 dark:text-black"
        title="Database backups"
        subtitle="Scheduled copies of the whole database, kept on the server"
      >
        <span className={hintClass}>
          {backups.loading ? "Loading…" : backups.dirty ? "Unsaved" : "Saved"}
        </span>
      </SettingsSectionHeader>

      <SettingsCard>
        {!status.supported ? (
          <SettingsRow
            title="Not available"
            description="Scheduled backups need a SQLite database. Use your database's own backup tools on this server."
          />
        ) : (
          <>
            {scheduledFailure ? (
              <div
                role="alert"
                data-testid="backup-failure-banner"
                className="flex items-start gap-2 border-b-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200 sm:px-5"
              >
                <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="break-words">{scheduledFailure.message}</p>
                  {scheduledFailure.detail ? (
                    <p className="mt-0.5 text-xs font-medium">
                      {scheduledFailure.detail}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            <SettingsRow
              title="Scheduled backups"
              description={scheduleDescription()}
            >
              <PlayfulSwitch
                checked={backups.enabled}
                onChange={() => backups.setEnabled(!backups.enabled)}
                ariaLabel="Toggle scheduled backups"
              />
            </SettingsRow>

            <SettingsRow
              title="Frequency"
              description={`Times are in the server's time zone (${zone})`}
            >
              <select
                aria-label="Backup frequency"
                value={form.frequency}
                onChange={(event) =>
                  backups.setForm({
                    ...form,
                    frequency: event.target.value as BackupFrequency,
                    custom: form.custom || status.config.schedule,
                  })
                }
                className={settingsSelectClass}
              >
                {FREQUENCIES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {form.frequency === "weekly" ? (
                <select
                  aria-label="Backup day"
                  value={form.weekday}
                  onChange={(event) =>
                    backups.setForm({
                      ...form,
                      weekday: Number(event.target.value),
                    })
                  }
                  className={settingsSelectClass}
                >
                  {WEEKDAYS.map((day, index) => (
                    <option key={day} value={index}>
                      {day}
                    </option>
                  ))}
                </select>
              ) : null}
              {usesTime ? (
                <input
                  type="time"
                  aria-label="Backup time"
                  value={form.time}
                  onChange={(event) =>
                    backups.setForm({ ...form, time: event.target.value })
                  }
                  className={settingsSelectClass}
                />
              ) : null}
              {form.frequency === "custom" ? (
                <input
                  aria-label="Cron expression"
                  value={form.custom}
                  onChange={(event) =>
                    backups.setForm({ ...form, custom: event.target.value })
                  }
                  placeholder="0 3 * * *"
                  spellCheck={false}
                  className={`${settingsSelectClass} w-40 font-mono`}
                />
              ) : null}
            </SettingsRow>

            <SettingsRow
              title="Keep backups for"
              description="Older backups are deleted after each run; 0 keeps them all"
            >
              <input
                type="number"
                min={0}
                max={3650}
                aria-label="Days to keep backups"
                value={backups.retentionDays}
                onChange={(event) =>
                  backups.setRetentionDays(Number(event.target.value))
                }
                className={`${settingsSelectClass} w-20`}
              />
              <span className={hintClass}>days</span>
              <button
                onClick={() => void backups.save()}
                disabled={!backups.dirty || backups.saving}
                className={settingsPrimaryButtonClass}
              >
                {backups.saving ? "Saving…" : "Save schedule"}
              </button>
            </SettingsRow>

            <SettingsRow
              title="Back up now"
              description={
                status.lastRun
                  ? status.lastRun.ok
                    ? `Last backup: ${formatServerTime(status.lastRun.at, zone)}`
                    : `Last backup failed: ${status.lastRun.error ?? "unknown error"}`
                  : `Stored in ${status.directory}`
              }
            >
              <button
                onClick={() => void backups.runNow()}
                disabled={backups.runningNow || status.running}
                className={settingsButtonClass}
              >
                {backups.runningNow || status.running
                  ? "Backing up…"
                  : "Back up now"}
              </button>
            </SettingsRow>

            <div className="px-4 py-3.5 sm:px-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                Stored backups
              </h3>
              {status.backups.length === 0 ? (
                <p className="mt-1 text-xs font-medium text-slate-500 dark:text-neutral-400">
                  No backups yet.
                </p>
              ) : (
                <ul
                  aria-label="Stored backups"
                  className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-neutral-800"
                >
                  {status.backups.map((file) => (
                    <li
                      key={file.name}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {formatServerTime(file.createdAt, zone)}
                        </div>
                        <div className="truncate font-mono text-xs text-slate-500 dark:text-neutral-400">
                          {file.name} · {formatBytes(file.size)}
                        </div>
                      </div>
                      <a
                        href={backups.downloadUrl(file.name)}
                        download={file.name}
                        aria-label={`Download ${file.name}`}
                        title="Download"
                        className="ui-icon-button"
                      >
                        <Download size={16} />
                      </a>
                      <button
                        onClick={() => setDeleteTarget(file.name)}
                        aria-label={`Delete ${file.name}`}
                        title="Delete"
                        className="ui-icon-button"
                      >
                        <Trash2 size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs font-medium text-slate-500 dark:text-neutral-400">
                A backup holds every account and drawing on this server. It
                lives on the same disk as the database, so download a copy now
                and then.
              </p>
            </div>
          </>
        )}
      </SettingsCard>

      <ConfirmModal
        isOpen={deleteTarget !== null}
        title="Delete backup"
        message={`Delete ${deleteTarget ?? ""}? This cannot be undone.`}
        confirmText="Delete backup"
        onConfirm={() => {
          const name = deleteTarget;
          setDeleteTarget(null);
          if (name) void backups.remove(name);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
};

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as api from "../../api";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import {
  cronToForm,
  formToCron,
  type BackupScheduleForm,
} from "./backupSchedule";

export type BackupFile = { name: string; size: number; createdAt: string };

export type BackupRun = {
  at: string;
  ok: boolean;
  trigger: "schedule" | "manual";
  file: string | null;
  error: string | null;
};

export type BackupStatus = {
  supported: boolean;
  config: {
    enabled: boolean;
    schedule: string;
    retentionDays: number;
    source: "environment" | "admin";
  };
  directory: string;
  serverTime: string;
  serverTimeZone: string;
  nextRunAt: string | null;
  running: boolean;
  lastRun: BackupRun | null;
  /**
   * The last run the schedule itself started, how many of them failed in a
   * row, and whether the admins were mailed about it. Absent on older servers.
   */
  lastScheduledRun?: BackupRun | null;
  scheduledFailureStreak?: number;
  scheduledFailureNotified?: boolean;
  backups: BackupFile[];
};

type UseBackupSettingsParams = {
  authEnabled: boolean | null;
  isAdmin: boolean;
  setError: (message: string) => void;
};

const sanitizeRetention = (value: number) =>
  Number.isFinite(value) ? Math.min(3650, Math.max(0, Math.round(value))) : 0;

export const useBackupSettings = ({
  authEnabled,
  isAdmin,
  setError,
}: UseBackupSettingsParams) => {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [form, setForm] = useState<BackupScheduleForm>(() =>
    cronToForm("0 3 * * *"),
  );
  const [retentionDays, setRetentionDays] = useState(14);

  const applyStatus = useCallback((next: BackupStatus) => {
    setStatus(next);
    setEnabled(next.config.enabled);
    setForm(cronToForm(next.config.schedule));
    setRetentionDays(next.config.retentionDays);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.api.get<BackupStatus>("/auth/backups");
      applyStatus(response.data);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, "Failed to load backups"));
    } finally {
      setLoading(false);
    }
  }, [applyStatus, setError]);

  useEffect(() => {
    if (!authEnabled || !isAdmin) return;
    void load();
  }, [authEnabled, isAdmin, load]);

  const schedule = useMemo(() => formToCron(form), [form]);
  const dirty = Boolean(
    status &&
    (status.config.enabled !== enabled ||
      formToCron(cronToForm(status.config.schedule)) !== schedule ||
      status.config.retentionDays !== sanitizeRetention(retentionDays)),
  );

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await api.api.put<BackupStatus>("/auth/backups/config", {
        enabled,
        schedule,
        retentionDays: sanitizeRetention(retentionDays),
      });
      applyStatus(response.data);
      toast.success("Backup schedule saved");
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, "Failed to save the backup schedule"));
    } finally {
      setSaving(false);
    }
  }, [saving, enabled, schedule, retentionDays, applyStatus, setError]);

  const runNow = useCallback(async () => {
    if (runningNow) return;
    setRunningNow(true);
    setError("");
    try {
      const response = await api.api.post<BackupStatus>("/auth/backups/run");
      // Keep unsaved edits in the form: only the list and run details change.
      setStatus(response.data);
      toast.success("Backup created");
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, "Backup failed"));
    } finally {
      setRunningNow(false);
    }
  }, [runningNow, setError]);

  const remove = useCallback(
    async (name: string) => {
      setError("");
      try {
        const response = await api.api.delete<BackupStatus>(
          `/auth/backups/files/${encodeURIComponent(name)}`,
        );
        setStatus(response.data);
        toast.success("Backup deleted");
      } catch (err: unknown) {
        setError(getApiErrorMessage(err, "Failed to delete the backup"));
      }
    },
    [setError],
  );

  const downloadUrl = useCallback(
    (name: string) =>
      `${api.API_URL}/auth/backups/files/${encodeURIComponent(name)}`,
    [],
  );

  return {
    status,
    loading,
    saving,
    runningNow,
    dirty,
    enabled,
    form,
    retentionDays,
    setEnabled,
    setForm,
    setRetentionDays,
    save,
    runNow,
    remove,
    downloadUrl,
  };
};

export type BackupSettingsState = ReturnType<typeof useBackupSettings>;

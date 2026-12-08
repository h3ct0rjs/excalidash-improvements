import { Request, Response } from "express";
import { z } from "zod";
import type { RegisterAdminRoutesDeps } from "../auth/adminRoutes";
import { logAuditEvent } from "../utils/audit";
import {
  getBackupManager,
  MAX_BACKUP_RETENTION_DAYS,
  validateBackupSchedule,
} from "./manager";

// Fork: admin routes for scheduled database backups (mounted under /auth).
// A backup is a full copy of the database, password hashes included, so every
// route here is admin only and downloads are written to the audit log.

const backupConfigSchema = z.object({
  enabled: z.boolean(),
  schedule: z.string().trim().min(1).max(120),
  retentionDays: z.number().int().min(0).max(MAX_BACKUP_RETENTION_DAYS),
});

export const registerAdminBackupRoutes = (deps: RegisterAdminRoutesDeps) => {
  const {
    router,
    prisma,
    requireAuth,
    ensureAuthEnabled,
    ensureSystemConfig,
    requireAdmin,
    requireCsrf,
    defaultSystemConfigId,
  } = deps;

  const audit = (
    req: Request & { user: NonNullable<Request["user"]> },
    action: string,
    details: Record<string, unknown>,
  ) =>
    logAuditEvent({
      userId: req.user.id,
      action,
      resource: "backups",
      ipAddress: req.ip || req.connection.remoteAddress || undefined,
      userAgent: req.headers["user-agent"] || undefined,
      details,
    });

  const unavailable = (res: Response) =>
    res.status(503).json({
      error: "Unavailable",
      message: "Backups are not available on this server",
    });

  const unsupported = (res: Response) =>
    res.status(409).json({
      error: "Conflict",
      message: "Scheduled backups need a SQLite database",
    });

  router.get("/backups", requireAuth, async (req: Request, res: Response) => {
    try {
      if (!(await ensureAuthEnabled(res))) return;
      if (!requireAdmin(req, res)) return;
      const manager = getBackupManager();
      if (!manager) return unavailable(res);
      await manager.loadSettings();
      res.json(await manager.getStatus());
    } catch (error) {
      console.error("Get backups error:", error);
      res.status(500).json({
        error: "Internal server error",
        message: "Failed to load backups",
      });
    }
  });

  router.put(
    "/backups/config",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!(await ensureAuthEnabled(res))) return;
        if (!requireCsrf(req, res)) return;
        if (!requireAdmin(req, res)) return;
        const manager = getBackupManager();
        if (!manager) return unavailable(res);
        if (!manager.supported) return unsupported(res);
        const parsed = backupConfigSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            error: "Validation error",
            message: "Invalid backup settings",
          });
        }
        const scheduleError = validateBackupSchedule(parsed.data.schedule);
        if (scheduleError) {
          return res
            .status(400)
            .json({ error: "Validation error", message: scheduleError });
        }
        await ensureSystemConfig();
        await prisma.systemConfig.update({
          where: { id: defaultSystemConfigId },
          data: {
            backupScheduleEnabled: parsed.data.enabled,
            backupScheduleCron: parsed.data.schedule,
            backupRetentionDays: parsed.data.retentionDays,
          },
        });
        await manager.loadSettings();
        await audit(req, "admin_backup_schedule_updated", { ...parsed.data });
        res.json(await manager.getStatus());
      } catch (error) {
        console.error("Update backup settings error:", error);
        res.status(500).json({
          error: "Internal server error",
          message: "Failed to save backup settings",
        });
      }
    },
  );

  router.post(
    "/backups/run",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!(await ensureAuthEnabled(res))) return;
        if (!requireCsrf(req, res)) return;
        if (!requireAdmin(req, res)) return;
        const manager = getBackupManager();
        if (!manager) return unavailable(res);
        if (!manager.supported) return unsupported(res);
        if (manager.isRunning()) {
          return res.status(409).json({
            error: "Conflict",
            message: "A backup is already running",
          });
        }
        const run = await manager.runNow();
        await audit(req, "admin_backup_created", {
          ok: run.ok,
          file: run.file,
        });
        if (!run.ok) {
          return res.status(500).json({
            error: "Internal server error",
            message: run.error || "Backup failed",
          });
        }
        res.json(await manager.getStatus());
      } catch (error) {
        console.error("Run backup error:", error);
        res.status(500).json({
          error: "Internal server error",
          message: "Backup failed",
        });
      }
    },
  );

  router.get(
    "/backups/files/:name",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!(await ensureAuthEnabled(res))) return;
        if (!requireAdmin(req, res)) return;
        const manager = getBackupManager();
        if (!manager) return unavailable(res);
        const name = String(req.params.name);
        const filePath = await manager.resolveBackupPath(name);
        if (!filePath) {
          return res
            .status(404)
            .json({ error: "Not found", message: "Backup not found" });
        }
        await audit(req, "admin_backup_downloaded", { file: name });
        res.setHeader("Cache-Control", "no-store");
        res.download(filePath, name, (error) => {
          if (error && !res.headersSent) {
            res.status(500).json({
              error: "Internal server error",
              message: "Failed to download backup",
            });
          }
        });
      } catch (error) {
        console.error("Download backup error:", error);
        res.status(500).json({
          error: "Internal server error",
          message: "Failed to download backup",
        });
      }
    },
  );

  router.delete(
    "/backups/files/:name",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!(await ensureAuthEnabled(res))) return;
        if (!requireCsrf(req, res)) return;
        if (!requireAdmin(req, res)) return;
        const manager = getBackupManager();
        if (!manager) return unavailable(res);
        const name = String(req.params.name);
        if (!(await manager.deleteBackup(name))) {
          return res
            .status(404)
            .json({ error: "Not found", message: "Backup not found" });
        }
        await audit(req, "admin_backup_deleted", { file: name });
        res.json(await manager.getStatus());
      } catch (error) {
        console.error("Delete backup error:", error);
        res.status(500).json({
          error: "Internal server error",
          message: "Failed to delete backup",
        });
      }
    },
  );
};

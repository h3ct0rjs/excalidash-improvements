import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import type { PrismaClient } from "../generated/client";
import { getTestPrisma, setupTestDb } from "./testUtils";

// Fork: scheduled backups configured from the admin page.

const backupDir = fs.mkdtempSync(
  path.join(os.tmpdir(), "excalidash-backup-admin-"),
);
// Read by the config module, which is loaded with the app in beforeAll.
process.env.BACKUP_DIR = backupDir;
process.env.BACKUP_SCHEDULE = "0 30 2 * * *";
process.env.BACKUP_RETENTION_DAYS = "7";

describe("backup schedule helpers", () => {
  let manager: typeof import("../backups/manager");
  let scheduler: typeof import("../backups/scheduler");
  beforeAll(async () => {
    manager = await import("../backups/manager");
    scheduler = await import("../backups/scheduler");
  });

  it("follows the environment until an admin saves settings", () => {
    const env = { schedule: "0 4 * * *", retentionDays: 14 };
    expect(manager.resolveBackupSettings(env, null)).toEqual({
      enabled: true,
      schedule: "0 4 * * *",
      retentionDays: 14,
      source: "environment",
    });
    expect(
      manager.resolveBackupSettings(
        { schedule: null, retentionDays: 14 },
        null,
      ),
    ).toMatchObject({ enabled: false, source: "environment" });
    expect(
      manager.resolveBackupSettings(env, {
        backupScheduleEnabled: false,
        backupScheduleCron: "15 1 * * 0",
        backupRetentionDays: 0,
      }),
    ).toEqual({
      enabled: false,
      schedule: "15 1 * * 0",
      retentionDays: 0,
      source: "admin",
    });
  });

  it("rejects invalid and too frequent schedules", () => {
    expect(manager.validateBackupSchedule("0 3 * * *")).toBeNull();
    expect(manager.validateBackupSchedule("*/5 * * * *")).toBeNull();
    expect(manager.validateBackupSchedule("nope")).toMatch(/cron/i);
    expect(manager.validateBackupSchedule("* * * * *")).toMatch(/five/);
    expect(manager.validateBackupSchedule("* 0 3 * * *")).toMatch(/five/);
    expect(manager.validateBackupSchedule("0,2 3 * * *")).toMatch(/five/);
    expect(manager.validateBackupSchedule("0,58 * * * *")).toMatch(/five/);
  });

  it("finds the next run of a schedule", () => {
    const from = new Date(2026, 11, 8, 10, 15, 30);
    const daily = manager.nextCronRun(
      scheduler.parseCronSchedule("0 3 * * *"),
      from,
    )!;
    expect([daily.getDate(), daily.getHours(), daily.getMinutes()]).toEqual([
      9, 3, 0,
    ]);
    const hourly = manager.nextCronRun(
      scheduler.parseCronSchedule("0 * * * *"),
      from,
    )!;
    expect([hourly.getDate(), hourly.getHours()]).toEqual([8, 11]);
    // 2026-12-08 is a Tuesday; the next Sunday is the 13th.
    const weekly = manager.nextCronRun(
      scheduler.parseCronSchedule("30 4 * * 0"),
      from,
    )!;
    expect([weekly.getDate(), weekly.getHours(), weekly.getMinutes()]).toEqual([
      13, 4, 30,
    ]);
    expect(
      manager.nextCronRun(scheduler.parseCronSchedule("0 0 31 2 *"), from),
    ).toBeNull();
  });

  it("only accepts backup file names", () => {
    expect(
      manager.isBackupFileName("excalidash-sqlite-2026-12-08T04-00-00-000Z.db"),
    ).toBe(true);
    for (const name of [
      "../dev.db",
      "excalidash-sqlite-../x.db",
      "excalidash-sqlite-a.db.partial",
      "pre-animate8-2026-12-08.db",
      "excalidash-sqlite-a/b.db",
    ]) {
      expect(manager.isBackupFileName(name)).toBe(false);
    }
  });
});

describe("Fork: admin backup routes", () => {
  const userAgent = "vitest-fork-backups";
  let prisma: PrismaClient;
  let app: any;

  type Session = { token: string; agent: any; csrf: [string, string] };
  let admin: Session;
  let member: Session;

  const createSession = async (email: string, role: "ADMIN" | "USER") => {
    const { config } = await import("../config");
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash("password123", 4),
        name: email,
        role,
        isActive: true,
      },
      select: { id: true, email: true },
    });
    const token = jwt.sign(
      { userId: user.id, email: user.email, type: "access" },
      config.jwtSecret,
      { expiresIn: "10m" },
    );
    const agent = request.agent(app);
    const csrf = await agent.get("/csrf-token").set("User-Agent", userAgent);
    return {
      token,
      agent,
      csrf: [csrf.body.header, csrf.body.token],
    } as Session;
  };

  const call = (
    session: Session,
    method: "get" | "post" | "put" | "delete",
    url: string,
    body?: unknown,
    withCsrf = true,
  ) => {
    let req = session.agent[method](url)
      .set("User-Agent", userAgent)
      .set("Authorization", `Bearer ${session.token}`);
    if (withCsrf) req = req.set(session.csrf[0], session.csrf[1]);
    return body === undefined ? req : req.send(body);
  };

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));
    await prisma.systemConfig.upsert({
      where: { id: "default" },
      update: { authEnabled: true, registrationEnabled: false },
      create: { id: "default", authEnabled: true, registrationEnabled: false },
    });
    admin = await createSession("admin-backups@test.local", "ADMIN");
    member = await createSession("member-backups@test.local", "USER");
  }, 120000);

  afterAll(async () => {
    await prisma.$disconnect();
    fs.rmSync(backupDir, { recursive: true, force: true });
  });

  it("is admin only", async () => {
    expect((await request(app).get("/auth/backups")).status).toBe(401);
    expect((await call(member, "get", "/auth/backups")).status).toBe(403);
    expect((await call(member, "post", "/auth/backups/run")).status).toBe(403);
    expect(
      (
        await call(member, "put", "/auth/backups/config", {
          enabled: true,
          schedule: "0 3 * * *",
          retentionDays: 3,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          member,
          "get",
          "/auth/backups/files/excalidash-sqlite-missing.db",
        )
      ).status,
    ).toBe(403);
  });

  it("reports the environment schedule by default", async () => {
    const status = await call(admin, "get", "/auth/backups");
    expect(status.status).toBe(200);
    expect(status.body.supported).toBe(true);
    expect(status.body.config).toEqual({
      enabled: true,
      schedule: "0 30 2 * * *",
      retentionDays: 7,
      source: "environment",
    });
    expect(typeof status.body.nextRunAt).toBe("string");
    expect(status.body.backups).toEqual([]);
  });

  it("saves, validates and applies a schedule", async () => {
    const body = { enabled: true, schedule: "15 5 * * 1", retentionDays: 30 };
    expect(
      (await call(admin, "put", "/auth/backups/config", body, false)).status,
    ).toBe(403);
    for (const invalid of [
      { ...body, schedule: "every day" },
      { ...body, schedule: "* * * * *" },
      { ...body, retentionDays: -1 },
      { ...body, retentionDays: 1.5 },
      { ...body, enabled: "yes" },
    ]) {
      expect(
        (await call(admin, "put", "/auth/backups/config", invalid)).status,
      ).toBe(400);
    }

    const saved = await call(admin, "put", "/auth/backups/config", body);
    expect(saved.status).toBe(200);
    expect(saved.body.config).toEqual({ ...body, source: "admin" });
    const next = new Date(saved.body.nextRunAt);
    expect([next.getDay(), next.getHours(), next.getMinutes()]).toEqual([
      1, 5, 15,
    ]);

    const off = await call(admin, "put", "/auth/backups/config", {
      ...body,
      enabled: false,
    });
    expect(off.body.config.enabled).toBe(false);
    expect(off.body.nextRunAt).toBeNull();
    const row = await prisma.systemConfig.findUnique({
      where: { id: "default" },
    });
    expect(row).toMatchObject({
      backupScheduleEnabled: false,
      backupScheduleCron: "15 5 * * 1",
      backupRetentionDays: 30,
    });
  });

  it("creates, lists, downloads and deletes a backup", async () => {
    expect(
      (await call(admin, "post", "/auth/backups/run", undefined, false)).status,
    ).toBe(403);
    const run = await call(admin, "post", "/auth/backups/run");
    expect(run.status).toBe(200);
    expect(run.body.lastRun).toMatchObject({ ok: true, trigger: "manual" });
    expect(run.body.backups).toHaveLength(1);
    const [backup] = run.body.backups;
    expect(backup.name).toBe(run.body.lastRun.file);
    expect(backup.size).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(backupDir, backup.name))).toBe(true);

    // Other files in the directory are neither listed nor reachable.
    fs.writeFileSync(path.join(backupDir, "manual-copy.db"), "x");
    const listed = await call(admin, "get", "/auth/backups");
    expect(listed.body.backups.map((b: any) => b.name)).toEqual([backup.name]);
    for (const name of ["manual-copy.db", "..%2Fmanual-copy.db"]) {
      expect(
        (await call(admin, "get", `/auth/backups/files/${name}`)).status,
      ).toBe(404);
      expect(
        (await call(admin, "delete", `/auth/backups/files/${name}`)).status,
      ).toBe(404);
    }
    expect(fs.existsSync(path.join(backupDir, "manual-copy.db"))).toBe(true);

    const download = await call(
      admin,
      "get",
      `/auth/backups/files/${backup.name}`,
    ).buffer(true);
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain(backup.name);
    expect(download.headers["cache-control"]).toBe("no-store");
    expect(Number(download.headers["content-length"])).toBe(backup.size);

    expect(
      (
        await call(
          admin,
          "delete",
          `/auth/backups/files/${backup.name}`,
          undefined,
          false,
        )
      ).status,
    ).toBe(403);
    const removed = await call(
      admin,
      "delete",
      `/auth/backups/files/${backup.name}`,
    );
    expect(removed.status).toBe(200);
    expect(removed.body.backups).toEqual([]);
    expect(fs.existsSync(path.join(backupDir, backup.name))).toBe(false);
  });
});

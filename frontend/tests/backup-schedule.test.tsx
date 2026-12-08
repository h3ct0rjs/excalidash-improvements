import { describe, expect, it } from "vitest";
import {
  cronToForm,
  formatBytes,
  formToCron,
  type BackupScheduleForm,
} from "../src/pages/admin/backupSchedule";

const form = (patch: Partial<BackupScheduleForm>): BackupScheduleForm => ({
  frequency: "daily",
  time: "03:00",
  weekday: 0,
  custom: "",
  ...patch,
});

describe("backup schedule form", () => {
  it("builds a cron expression for each frequency", () => {
    expect(formToCron(form({ frequency: "hourly" }))).toBe("0 * * * *");
    expect(formToCron(form({ frequency: "every6h" }))).toBe("0 */6 * * *");
    expect(formToCron(form({ frequency: "every12h" }))).toBe("0 */12 * * *");
    expect(formToCron(form({ frequency: "daily", time: "04:05" }))).toBe(
      "5 4 * * *",
    );
    expect(
      formToCron(form({ frequency: "weekly", time: "23:30", weekday: 6 })),
    ).toBe("30 23 * * 6");
    expect(
      formToCron(form({ frequency: "custom", custom: " 0 2 1 * * " })),
    ).toBe("0 2 1 * *");
  });

  it("falls back to 03:00 for a time it cannot read", () => {
    expect(formToCron(form({ time: "" }))).toBe("0 3 * * *");
    expect(formToCron(form({ time: "25:00" }))).toBe("0 3 * * *");
  });

  it("reads the common cron expressions back into the form", () => {
    expect(cronToForm("0 * * * *").frequency).toBe("hourly");
    expect(cronToForm("0 */6 * * *").frequency).toBe("every6h");
    expect(cronToForm("0 */12 * * *").frequency).toBe("every12h");
    expect(cronToForm("5 4 * * *")).toMatchObject({
      frequency: "daily",
      time: "04:05",
    });
    expect(cronToForm("30 23 * * 7")).toMatchObject({
      frequency: "weekly",
      time: "23:30",
      weekday: 0,
    });
  });

  it("accepts the six-field form the server uses", () => {
    expect(cronToForm("0 0 4 * * *")).toMatchObject({
      frequency: "daily",
      time: "04:00",
    });
  });

  it("keeps anything else as a custom expression", () => {
    for (const cron of [
      "0 2 1 * *",
      "*/15 * * * *",
      "0 3 * * 1-5",
      "30 0 4 * * *",
      "nonsense",
    ]) {
      expect(cronToForm(cron)).toMatchObject({
        frequency: "custom",
        custom: cron,
      });
    }
  });

  it("round-trips every preset", () => {
    for (const cron of [
      "0 * * * *",
      "0 */6 * * *",
      "15 2 * * *",
      "0 5 * * 3",
    ]) {
      expect(formToCron(cronToForm(cron))).toBe(cron);
    }
  });

  it("formats file sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
  });
});

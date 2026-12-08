-- Scheduled backup settings edited from the admin page (null = follow the environment).
ALTER TABLE "SystemConfig" ADD COLUMN "backupScheduleEnabled" BOOLEAN;
ALTER TABLE "SystemConfig" ADD COLUMN "backupScheduleCron" TEXT;
ALTER TABLE "SystemConfig" ADD COLUMN "backupRetentionDays" INTEGER;

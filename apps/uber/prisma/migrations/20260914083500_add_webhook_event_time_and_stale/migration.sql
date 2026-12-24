-- AlterTable
ALTER TABLE "webhook_events" ADD COLUMN "eventTime" TIMESTAMP(3),
ADD COLUMN "stale" BOOLEAN NOT NULL DEFAULT false;

-- M9 Async Backbone: Notification table and OutboxEvent enhancements
-- This migration adds the Notification table for user-facing notifications
-- and adds a dead_letter column to OutboxEvent for the dead-letter queue.

-- Create Notification table
CREATE TABLE "Notification" (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id         uuid NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    type            text NOT NULL,
    payload         jsonb NOT NULL DEFAULT '{}',
    read_at         timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "Notification_user_id_idx" ON "Notification" (user_id);
CREATE INDEX "Notification_read_at_idx" ON "Notification" (read_at);

-- Add dead_letter column to OutboxEvent for dead-letter queue
ALTER TABLE "OutboxEvent" ADD COLUMN IF NOT EXISTS dead_letter boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "OutboxEvent_dead_letter_idx" ON "OutboxEvent" (dead_letter);

-- Grant privileges to markethub_app role
GRANT SELECT, INSERT, UPDATE ON "Notification" TO markethub_app;
GRANT SELECT, INSERT, UPDATE ON "OutboxEvent" TO markethub_app;
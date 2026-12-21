-- M8 payments/webhooks. Hand-written because `prisma migrate dev
-- --create-only` prompts interactively for the new unique constraint on
-- Payment(provider, provider_payment_id) in this non-interactive shell.
-- Existing Payment rows have provider_payment_id NULL (M7 created PENDING
-- rows only), and PostgreSQL treats NULLs as distinct in unique indexes,
-- so the constraint applies cleanly.

-- CreateTable PaymentEvent
CREATE TABLE "PaymentEvent" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "provider" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: webhook deduplication rests on this uniqueness (ADR-0008).
CREATE UNIQUE INDEX "PaymentEvent_provider_provider_event_id_key" ON "PaymentEvent"("provider", "provider_event_id");
CREATE INDEX "PaymentEvent_processed_at_idx" ON "PaymentEvent"("processed_at");

-- One provider payment id per provider (NULLs allowed until initiation).
CREATE UNIQUE INDEX "Payment_provider_provider_payment_id_key" ON "Payment"("provider", "provider_payment_id");

-- Enable RLS + FORCE: webhook events are system records. The webhook
-- processor runs its transaction with app.is_admin = true (system actor);
-- customers and merchants never read raw provider events.
ALTER TABLE "PaymentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEvent" FORCE ROW LEVEL SECURITY;

CREATE POLICY "payment_event_admin" ON "PaymentEvent"
    USING (
        current_setting('app.is_admin', true)::boolean = true
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
    );

-- Grant permissions to the non-owner application role.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_app') THEN
        CREATE ROLE markethub_app LOGIN;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PaymentEvent" TO markethub_app;

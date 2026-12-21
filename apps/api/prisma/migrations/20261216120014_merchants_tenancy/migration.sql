-- CreateTable
CREATE TABLE "Merchant" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "logo_file_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "commission_bps" INTEGER NOT NULL DEFAULT 0,
    "contact_email" TEXT NOT NULL,
    "contact_phone" TEXT NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Merchant_status_check" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
    CONSTRAINT "Merchant_commission_bps_check" CHECK ("commission_bps" >= 0)
);

-- CreateTable
CREATE TABLE "MerchantMember" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "merchant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'STAFF',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantMember_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MerchantMember_role_check" CHECK ("role" IN ('OWNER', 'STAFF'))
);

-- CreateIndex
CREATE UNIQUE INDEX "Merchant_slug_key" ON "Merchant"("slug");

-- CreateIndex
CREATE INDEX "Merchant_status_idx" ON "Merchant"("status");

-- CreateIndex
CREATE INDEX "MerchantMember_user_id_idx" ON "MerchantMember"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantMember_merchant_id_user_id_key" ON "MerchantMember"("merchant_id", "user_id");

-- AddForeignKey
ALTER TABLE "MerchantMember" ADD CONSTRAINT "MerchantMember_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantMember" ADD CONSTRAINT "MerchantMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enable RLS on merchant-owned tables
ALTER TABLE "Merchant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Merchant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "MerchantMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MerchantMember" FORCE ROW LEVEL SECURITY;

-- Create the tenant context setting (session-local, transaction-local via set_config with is_local=true)
-- This setting will be set by the application per transaction using:
-- SELECT set_config('app.current_merchant_id', '<merchant_id>', true);
-- The true parameter makes it transaction-local so it cannot leak through pooled connections.

-- RLS policy for Merchant table:
-- Merchants can only see their own row (when acting as merchant members)
-- Admins (platform_role = 'ADMIN') can see all merchants
-- The policy uses the transaction-local app.current_merchant_id setting
CREATE POLICY "merchant_tenant_isolation" ON "Merchant"
    USING (
        "id" = current_setting('app.current_merchant_id', true)::uuid
        OR current_setting('app.is_admin', true)::boolean = true
    )
    WITH CHECK (
        "id" = current_setting('app.current_merchant_id', true)::uuid
    );

-- RLS policy for MerchantMember table:
-- Users can only see their own merchant memberships
-- Admins can see all merchant memberships
CREATE POLICY "merchant_member_tenant_isolation" ON "MerchantMember"
    USING (
        "user_id" = current_setting('app.current_user_id', true)::uuid
        OR current_setting('app.is_admin', true)::boolean = true
    )
    WITH CHECK (
        "user_id" = current_setting('app.current_user_id', true)::uuid
    );

-- Grant permissions to the application role (markethub_app)
-- The owner role (markethub_owner) runs migrations; the app connects as markethub_app
-- These grants will be applied when the non-owner role is created in deployment
-- GRANT SELECT, INSERT, UPDATE, DELETE ON "Merchant", "MerchantMember" TO markethub_app;
-- GRANT USAGE ON SCHEMA public TO markethub_app;
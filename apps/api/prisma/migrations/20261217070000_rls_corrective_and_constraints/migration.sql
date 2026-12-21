-- Corrective RLS, constraint, grant and key migration (M1–M8 audit fixes).
--
-- Applied on top of the 8 migrations that created the schema. Nothing here is
-- destructive: it only repairs policies, adds missing constraints/keys/grants,
-- and introduces append-only / immutability triggers.
--
-- Design notes (approved with the human mentor on 2026-12-17):
--   * Tenant context is transaction-local (set_config(..., true)) and must be
--     set inside the same transaction as every merchant-scoped query.
--   * Every `current_setting(...)` cast is guarded with NULLIF(..., '') so an
--     absent/empty setting yields NULL (no rows) instead of `invalid input syntax`.
--   * Public catalogue reads (ACTIVE product of APPROVED merchant) do not
--     require any tenant setting; they are served by dedicated policies.
--   * Guest carts are scoped by a server-issued guest token via
--     app.current_guest_token.
--   * Platform/admin access is via the guarded app.is_admin setting.
--   * markethub_app is the non-owner application role; markethub_owner runs
--     migrations and bypasses RLS (and is never used by the app/tests).

-- ===========================================================================
-- 1. Grants for the non-owner application role (least privilege).
-- ===========================================================================
GRANT USAGE ON SCHEMA public TO markethub_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON "Merchant" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "MerchantMember" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Category" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Product" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductVariant" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductImage" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "FileAsset" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "InventoryItem" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "StockMovement" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Cart" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CartItem" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "InventoryReservation" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Address" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Order" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "MerchantOrder" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "OrderItem" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "OrderStatusHistory" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Payment" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "IdempotencyKey" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "OutboxEvent" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PaymentEvent" TO markethub_app;

GRANT USAGE, SELECT ON SEQUENCE "order_number_seq" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "User" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "RefreshToken" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "UserToken" TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "AuditLog" TO markethub_app;
GRANT SELECT ON "_prisma_migrations" TO markethub_app;

-- ===========================================================================
-- 2. Missing unique constraints required as composite-FK referral targets.
-- ===========================================================================
ALTER TABLE "Product"
  ADD CONSTRAINT "Product_id_merchant_id_key" UNIQUE ("id", "merchant_id");

ALTER TABLE "FileAsset"
  ADD CONSTRAINT "FileAsset_id_merchant_id_key" UNIQUE ("id", "merchant_id");

-- ===========================================================================
-- 3. Missing CHECK constraints (database-level invariants, AGENTS.md §7).
-- ===========================================================================
ALTER TABLE "Merchant"
  ADD CONSTRAINT "Merchant_commission_bps_max_check"
  CHECK ("commission_bps" BETWEEN 0 AND 10000);

ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_compare_at_minor_nonneg_check"
  CHECK ("compare_at_minor" IS NULL OR "compare_at_minor" >= 0);

ALTER TABLE "CartItem"
  ADD CONSTRAINT "CartItem_quantity_positive_check"
  CHECK ("quantity" > 0);

ALTER TABLE "CartItem"
  ADD CONSTRAINT "CartItem_price_when_added_minor_nonneg_check"
  CHECK ("price_when_added_minor" >= 0);

ALTER TABLE "InventoryReservation"
  ADD CONSTRAINT "InventoryReservation_quantity_positive_check"
  CHECK ("quantity" > 0);

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_currency_alpha3_check"
  CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "PaymentEvent"
  ADD CONSTRAINT "PaymentEvent_type_nonempty_check"
  CHECK ("type" <> '');

-- Case-insensitive category slug uniqueness: Electronics and electronics are
-- the same slug (Prisma cannot express expression indexes, so this lives in SQL).
CREATE UNIQUE INDEX IF NOT EXISTS "Category_slug_lower_key" ON "Category" (lower("slug"));

-- One active cart per authenticated user (guest_token is already unique).
CREATE UNIQUE INDEX IF NOT EXISTS "Cart_user_id_one_active_key" ON "Cart" ("user_id") WHERE "user_id" IS NOT NULL;

-- ===========================================================================
-- 4. Composite / ownership foreign keys (AGENTS.md §7, §8).
-- ===========================================================================
ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_product_merchant_fkey"
  FOREIGN KEY ("product_id", "merchant_id")
  REFERENCES "Product" ("id", "merchant_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductImage"
  ADD CONSTRAINT "ProductImage_product_merchant_fkey"
  FOREIGN KEY ("product_id", "merchant_id")
  REFERENCES "Product" ("id", "merchant_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductImage"
  ADD CONSTRAINT "ProductImage_file_merchant_fkey"
  FOREIGN KEY ("file_id", "merchant_id")
  REFERENCES "FileAsset" ("id", "merchant_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Merchant.logo_file_id must reference a FileAsset owned by the same merchant.
ALTER TABLE "Merchant"
  ADD CONSTRAINT "Merchant_logo_file_fkey"
  FOREIGN KEY ("logo_file_id", "id")
  REFERENCES "FileAsset" ("id", "merchant_id")
  ON DELETE SET NULL;

-- ===========================================================================
-- 5. Drop existing policies (recreated below with correct guards).
-- ===========================================================================
DROP POLICY IF EXISTS "merchant_tenant_isolation" ON "Merchant";
DROP POLICY IF EXISTS "merchant_member_tenant_isolation" ON "MerchantMember";
DROP POLICY IF EXISTS "merchant_member_access" ON "Merchant";
DROP POLICY IF EXISTS "merchant_member_row_access" ON "MerchantMember";
DROP POLICY IF EXISTS "category_read_active_and_admin" ON "Category";
DROP POLICY IF EXISTS "product_tenant_and_public" ON "Product";
DROP POLICY IF EXISTS "product_variant_tenant_and_public" ON "ProductVariant";
DROP POLICY IF EXISTS "product_image_tenant_and_public" ON "ProductImage";
DROP POLICY IF EXISTS "file_asset_tenant" ON "FileAsset";
DROP POLICY IF EXISTS "inventory_item_tenant" ON "InventoryItem";
DROP POLICY IF EXISTS "stock_movement_tenant" ON "StockMovement";
DROP POLICY IF EXISTS "cart_owner" ON "Cart";
DROP POLICY IF EXISTS "cart_item_tenant" ON "CartItem";
DROP POLICY IF EXISTS "inventory_reservation_tenant" ON "InventoryReservation";
DROP POLICY IF EXISTS "address_owner" ON "Address";
DROP POLICY IF EXISTS "order_customer" ON "Order";
DROP POLICY IF EXISTS "merchant_order_tenant_or_customer" ON "MerchantOrder";
DROP POLICY IF EXISTS "order_item_tenant_or_customer" ON "OrderItem";
DROP POLICY IF EXISTS "order_status_history_access" ON "OrderStatusHistory";
DROP POLICY IF EXISTS "payment_customer" ON "Payment";
DROP POLICY IF EXISTS "idempotency_key_owner" ON "IdempotencyKey";
DROP POLICY IF EXISTS "outbox_event_access" ON "OutboxEvent";
DROP POLICY IF EXISTS "payment_event_admin" ON "PaymentEvent";

-- ===========================================================================
-- 6. Recreate all policies with NULLIF-guarded casts.
--
-- Convention:
--   NULLIF(current_setting('app.x', true), '')::type
--   yields NULL when the setting is absent or empty, so the comparison is
--   UNKNOWN (no rows) instead of raising invalid input syntax.
-- ===========================================================================

-- ---- Merchant (tenant root) ----
CREATE POLICY "merchant_tenant_isolation" ON "Merchant"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "id"
    );

CREATE POLICY "merchant_member_access" ON "Merchant"
    USING (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "Merchant"."id"
              AND mm."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- ---- MerchantMember ----
CREATE POLICY "merchant_member_tenant_isolation" ON "MerchantMember"
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

CREATE POLICY "merchant_member_row_access" ON "MerchantMember"
    USING (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

-- ---- Category (platform-wide, admin-managed; public reads active only) ----
CREATE POLICY "category_read_active_and_admin" ON "Category"
    USING (
        "archived_at" IS NULL
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- Product (public: active + approved merchant; owner/staff via tenant) ----
CREATE POLICY "product_tenant_and_public" ON "Product"
    USING (
        "status" = 'ACTIVE'
        AND EXISTS (
            SELECT 1 FROM "Merchant" m
            WHERE m."id" = "Product"."merchant_id"
              AND m."status" = 'APPROVED'
        )
        OR NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "Product"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "Product"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- ProductVariant ----
CREATE POLICY "product_variant_tenant_and_public" ON "ProductVariant"
    USING (
        "is_active" = true
        AND EXISTS (
            SELECT 1 FROM "Product" p
            JOIN "Merchant" m ON m."id" = p."merchant_id"
            WHERE p."id" = "ProductVariant"."product_id"
              AND p."status" = 'ACTIVE'
              AND m."status" = 'APPROVED'
        )
        OR NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "ProductVariant"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "ProductVariant"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- ProductImage ----
CREATE POLICY "product_image_tenant_and_public" ON "ProductImage"
    USING (
        EXISTS (
            SELECT 1 FROM "Product" p
            JOIN "Merchant" m ON m."id" = p."merchant_id"
            WHERE p."id" = "ProductImage"."product_id"
              AND p."status" = 'ACTIVE'
              AND m."status" = 'APPROVED'
        )
        OR NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "ProductImage"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "ProductImage"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- FileAsset ----
CREATE POLICY "file_asset_tenant" ON "FileAsset"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "FileAsset"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "FileAsset"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- InventoryItem / StockMovement ----
CREATE POLICY "inventory_item_tenant" ON "InventoryItem"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "InventoryItem"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "InventoryItem"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "stock_movement_tenant" ON "StockMovement"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "StockMovement"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "StockMovement"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- Cart: owner by user_id, guests by server-issued token ----
CREATE POLICY "cart_owner" ON "Cart"
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR "guest_token" = current_setting('app.current_guest_token', true)
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR "guest_token" = current_setting('app.current_guest_token', true)
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- CartItem (scoped through cart ownership) ----
CREATE POLICY "cart_item_tenant" ON "CartItem"
    USING (
        EXISTS (
            SELECT 1 FROM "Cart" c
            WHERE c."id" = "CartItem"."cart_id"
              AND (
                  c."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                  OR c."guest_token" = current_setting('app.current_guest_token', true)
                  OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM "Cart" c
            WHERE c."id" = "CartItem"."cart_id"
              AND (
                  c."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                  OR c."guest_token" = current_setting('app.current_guest_token', true)
                  OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
              )
        )
    );

-- ---- InventoryReservation (scoped through variant->merchant) ----
CREATE POLICY "inventory_reservation_tenant" ON "InventoryReservation"
    USING (
        EXISTS (
            SELECT 1 FROM "InventoryItem" ii
            JOIN "ProductVariant" v ON v."id" = ii."variant_id"
            WHERE ii."variant_id" = "InventoryReservation"."variant_id"
              AND (
                  NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = v."merchant_id"
                  OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM "InventoryItem" ii
            JOIN "ProductVariant" v ON v."id" = ii."variant_id"
            WHERE ii."variant_id" = "InventoryReservation"."variant_id"
              AND (
                  NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = v."merchant_id"
                  OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
              )
        )
    );

-- ---- Address / Order (customer-scoped) ----
CREATE POLICY "address_owner" ON "Address"
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "order_customer" ON "Order"
    USING (
        "customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        "customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- MerchantOrder / OrderItem (tenant-or-customer) ----
CREATE POLICY "merchant_order_tenant_or_customer" ON "MerchantOrder"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "MerchantOrder"."merchant_id"
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "MerchantOrder"."order_id"
              AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "MerchantOrder"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "order_item_tenant_or_customer" ON "OrderItem"
    USING (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "OrderItem"."merchant_id"
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "OrderItem"."order_id"
              AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = "OrderItem"."merchant_id"
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- ---- OrderStatusHistory / Payment / IdempotencyKey / OutboxEvent ----
CREATE POLICY "order_status_history_access" ON "OrderStatusHistory"
    USING (
        EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "OrderStatusHistory"."entity_id"
              AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
        OR NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = (
            SELECT "merchant_id" FROM "MerchantOrder" mo WHERE mo."id" = "OrderStatusHistory"."entity_id"
        )
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "payment_customer" ON "Payment"
    USING (
        EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "Payment"."order_id"
              AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
        OR NULLIF(current_setting('app.current_merchant_id', true), '')::uuid = (
            SELECT mo."merchant_id" FROM "MerchantOrder" mo
            JOIN "OrderItem" oi ON oi."merchant_order_id" = mo."id"
            WHERE oi."id" IN (
                SELECT "id" FROM "OrderItem" WHERE "order_id" = "Payment"."order_id" LIMIT 1
            )
        )
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "idempotency_key_owner" ON "IdempotencyKey"
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

CREATE POLICY "outbox_event_access" ON "OutboxEvent"
    USING (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR (
            "OutboxEvent"."aggregate_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OutboxEvent"."aggregate_id"
                  AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
    );

-- ---- PaymentEvent (admin only) ----
CREATE POLICY "payment_event_admin" ON "PaymentEvent"
    USING ( NULLIF(current_setting('app.is_admin', true), '')::boolean = true )
    WITH CHECK ( NULLIF(current_setting('app.is_admin', true), '')::boolean = true );

-- ===========================================================================
-- 7. Append-only / immutability triggers (AGENTS.md §9, §10).
-- ===========================================================================

-- StockMovement: append-only (no UPDATE/DELETE).
CREATE OR REPLACE FUNCTION stock_movement_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'StockMovement is append-only';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stock_movement_append_only_trigger ON "StockMovement";
CREATE TRIGGER stock_movement_append_only_trigger
    AFTER INSERT OR UPDATE OR DELETE ON "StockMovement"
    FOR EACH ROW EXECUTE FUNCTION stock_movement_append_only();

-- OrderItem: immutable snapshots (no UPDATE/DELETE after insert).
CREATE OR REPLACE FUNCTION order_item_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'OrderItem snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_item_immutable_trigger ON "OrderItem";
CREATE TRIGGER order_item_immutable_trigger
    AFTER UPDATE OR DELETE ON "OrderItem"
    FOR EACH ROW EXECUTE FUNCTION order_item_immutable();

-- bigint money columns (issue #8): widen all minor-unit columns to BIGINT.
ALTER TABLE "ProductVariant" ALTER COLUMN "price_minor" TYPE BIGINT USING "price_minor"::bigint;
ALTER TABLE "ProductVariant" ALTER COLUMN "compare_at_minor" TYPE BIGINT USING "compare_at_minor"::bigint;
ALTER TABLE "CartItem" ALTER COLUMN "price_when_added_minor" TYPE BIGINT USING "price_when_added_minor"::bigint;
ALTER TABLE "Order" ALTER COLUMN "subtotal_minor" TYPE BIGINT USING "subtotal_minor"::bigint;
ALTER TABLE "Order" ALTER COLUMN "shipping_minor" TYPE BIGINT USING "shipping_minor"::bigint;
ALTER TABLE "Order" ALTER COLUMN "discount_minor" TYPE BIGINT USING "discount_minor"::bigint;
ALTER TABLE "Order" ALTER COLUMN "total_minor" TYPE BIGINT USING "total_minor"::bigint;
ALTER TABLE "MerchantOrder" ALTER COLUMN "subtotal_minor" TYPE BIGINT USING "subtotal_minor"::bigint;
ALTER TABLE "MerchantOrder" ALTER COLUMN "shipping_minor" TYPE BIGINT USING "shipping_minor"::bigint;
ALTER TABLE "MerchantOrder" ALTER COLUMN "commission_minor" TYPE BIGINT USING "commission_minor"::bigint;
ALTER TABLE "MerchantOrder" ALTER COLUMN "payout_minor" TYPE BIGINT USING "payout_minor"::bigint;
ALTER TABLE "OrderItem" ALTER COLUMN "unit_price_minor" TYPE BIGINT USING "unit_price_minor"::bigint;
ALTER TABLE "OrderItem" ALTER COLUMN "line_total_minor" TYPE BIGINT USING "line_total_minor"::bigint;
ALTER TABLE "Payment" ALTER COLUMN "amount_minor" TYPE BIGINT USING "amount_minor"::bigint;

-- Order status transition guard (issue #44): defence-in-depth in PostgreSQL.
CREATE OR REPLACE FUNCTION order_status_transition_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
      (OLD."status" = 'PENDING_PAYMENT' AND NEW."status" IN ('PAID','EXPIRED','CANCELLED','PAYMENT_FAILED'))
      OR (OLD."status" = 'PAID' AND NEW."status" IN ('COMPLETED','CANCELLED'))
    ) THEN
      RAISE EXCEPTION 'Illegal Order status transition % -> %', OLD."status", NEW."status";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS order_status_transition_guard_trigger ON "Order";
CREATE TRIGGER order_status_transition_guard_trigger
  BEFORE UPDATE OF "status" ON "Order"
  FOR EACH ROW EXECUTE FUNCTION order_status_transition_guard();

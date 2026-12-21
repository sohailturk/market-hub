-- Resolve Critical audit issues 1, 2, 4, 5, 7, 8, 9 (RLS and expiry reason).
--
-- Review notes:
--   * Adds a narrow public-read path for APPROVED merchants so the existing
--     Product/ProductVariant/ProductImage public clauses and cart/checkout
--     merchant-status checks can see approved rows as the non-owner app role.
--     RLS is row-level only; API presenters remain responsible for exposing
--     only whitelisted merchant fields.
--   * Adds public availability reads for sellable InventoryItem rows only.
--   * Adds member-scoped SELECT access for merchant Products and FileAssets so
--     authorization/membership checks can resolve a resource before switching
--     to the verified merchant transaction context.
--   * Recreates outbox_event_access with snake_case columns and the customer
--     Order-owner clause in both USING and WITH CHECK (INSERT ... RETURNING).
--   * Extends StockMovement reason CHECK to include EXPIRY used by the
--     reservation expiry worker.
--
-- Additive/repair migration; no data is deleted or rewritten. Existing applied
-- migrations are not edited.

-- ---------------------------------------------------------------------------
-- 1. Public storefront reads (Issue 1)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "merchant_public_approved_read" ON "Merchant";
CREATE POLICY "merchant_public_approved_read" ON "Merchant"
    FOR SELECT
    TO markethub_app
    USING ("status" = 'APPROVED');

-- Merchant members may SELECT their merchant's products (including DRAFT and
-- ARCHIVED) under user-scoped context, before switching to merchant context
-- for writes. MerchantMember RLS still limits the membership subquery to the
-- current user's own rows.
DROP POLICY IF EXISTS "product_merchant_member_read" ON "Product";
CREATE POLICY "product_merchant_member_read" ON "Product"
    FOR SELECT
    TO markethub_app
    USING (
        EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "Product"."merchant_id"
              AND mm."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- ---------------------------------------------------------------------------
-- 2. Cart/storefront availability reads (Issue 2)
-- ---------------------------------------------------------------------------
-- Customers and guests may read stock rows only for sellable variants:
-- active variant -> ACTIVE product -> APPROVED merchant. The subqueries are
-- themselves constrained by the public product/variant/merchant policies.
DROP POLICY IF EXISTS "inventory_item_public_read" ON "InventoryItem";
CREATE POLICY "inventory_item_public_read" ON "InventoryItem"
    FOR SELECT
    TO markethub_app
    USING (
        EXISTS (
            SELECT 1
            FROM "ProductVariant" v
            JOIN "Product" p ON p."id" = v."product_id"
            JOIN "Merchant" m ON m."id" = p."merchant_id"
            WHERE v."id" = "InventoryItem"."variant_id"
              AND v."is_active" = true
              AND p."status" = 'ACTIVE'
              AND m."status" = 'APPROVED'
        )
    );

-- ---------------------------------------------------------------------------
-- 8. Member-scoped file resolution (Issue 8)
-- ---------------------------------------------------------------------------
-- Allows a merchant member to resolve a FileAsset by id under user context
-- so completeUpload/getFile can verify ownership before switching to merchant
-- context for writes. The membership subquery is limited by MerchantMember RLS.
DROP POLICY IF EXISTS "file_asset_member_read" ON "FileAsset";
CREATE POLICY "file_asset_member_read" ON "FileAsset"
    FOR SELECT
    TO markethub_app
    USING (
        EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "FileAsset"."merchant_id"
              AND mm."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- ---------------------------------------------------------------------------
-- 3. Expiry state transition audit reason (Issue 4)
-- ---------------------------------------------------------------------------
ALTER TABLE "StockMovement"
    DROP CONSTRAINT IF EXISTS "StockMovement_reason_check";
ALTER TABLE "StockMovement"
    ADD CONSTRAINT "StockMovement_reason_check"
    CHECK ("reason" IN ('RECEIVE', 'SALE', 'ADJUSTMENT', 'CANCELLATION', 'EXPIRY'));

-- ---------------------------------------------------------------------------
-- 4. Outbox RLS for checkout INSERT ... RETURNING and worker access (Issue 5)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "outbox_event_access" ON "OutboxEvent";
CREATE POLICY "outbox_event_access" ON "OutboxEvent"
    FOR ALL
    TO markethub_app
    USING (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR (
            "aggregate_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OutboxEvent"."aggregate_id"
                  AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
    )
    WITH CHECK (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR (
            "aggregate_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OutboxEvent"."aggregate_id"
                  AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
    );

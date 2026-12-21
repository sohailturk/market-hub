-- Tighten RLS write policies and complete command coverage.
--
-- Additive/repair migration: replaces policies only; no rows are rewritten or
-- deleted. The application role remains non-owner with FORCE ROW LEVEL SECURITY.
--
-- Fixes:
--   * Category, Product, ProductVariant and ProductImage public read clauses
--     were attached to ALL policies, allowing DELETE (and other writes) on
--     publicly readable rows. Public reads are now SELECT-only; writes require
--     the owning merchant context or admin context.
--   * Merchant member access was an ALL policy with no WITH CHECK, allowing a
--     member to update or delete the Merchant row. Member access is now
--     SELECT-only; writes require current_merchant_id = id or admin. Admin
--     updates also pass WITH CHECK now.
--   * MerchantMember self-row access allowed self-insert/update/delete. Members
--     can now only read their own memberships; writes require admin context
--     (member management elevates only after authorization).
--   * Order, MerchantOrder and OrderItem customer clauses allowed customers to
--     delete (and potentially update) their order rows. Customers can now only
--     read their own orders/merchant orders/items and insert a PENDING_PAYMENT
--     order; order/fulfilment mutations require admin or merchant context.
--     OrderItem snapshots have no UPDATE/DELETE policies (immutable).
--   * Payment customer access allowed inserting or updating arbitrary payment
--     state. Customers can insert only a PENDING payment matching their order
--     amount/currency, and update only a still-PENDING payment; state changes
--     require admin context. Merchant payment reads are not used by the API.
--   * OrderStatusHistory was ALL for customers/merchants, allowing audit trail
--     tampering. Reads/inserts remain scoped, UPDATE/DELETE are denied.
--   * OutboxEvent customer access was ALL; customers can now only insert/read
--     Order events for their own order. Relay updates require admin context.
--   * StockMovement was ALL for merchants; it is now append-only (SELECT and
--     INSERT only, no UPDATE/DELETE policies).
--   * Notification had no DELETE policy even though the API deletes a user's
--     own notifications; adds owner/admin DELETE.

-- Category ------------------------------------------------------------------
DROP POLICY IF EXISTS "category_read_active_and_admin" ON "Category";
DROP POLICY IF EXISTS "category_admin_write" ON "Category";

CREATE POLICY "category_read_active_and_admin" ON "Category"
  FOR SELECT
  USING (
    archived_at IS NULL
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "category_admin_write" ON "Category"
  FOR ALL
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true)
  WITH CHECK ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- Product -------------------------------------------------------------------
DROP POLICY IF EXISTS "product_tenant_and_public" ON "Product";
DROP POLICY IF EXISTS "product_tenant_access" ON "Product";
DROP POLICY IF EXISTS "product_public_read" ON "Product";

CREATE POLICY "product_tenant_access" ON "Product"
  FOR ALL
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  )
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "product_public_read" ON "Product"
  FOR SELECT
  USING (
    status = 'ACTIVE'
    AND EXISTS (
      SELECT 1
      FROM "Merchant" m
      WHERE m.id = "Product".merchant_id
        AND m.status = 'APPROVED'
    )
  );

-- ProductVariant ------------------------------------------------------------
DROP POLICY IF EXISTS "product_variant_tenant_and_public" ON "ProductVariant";
DROP POLICY IF EXISTS "product_variant_tenant_access" ON "ProductVariant";
DROP POLICY IF EXISTS "product_variant_public_read" ON "ProductVariant";

CREATE POLICY "product_variant_tenant_access" ON "ProductVariant"
  FOR ALL
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  )
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "product_variant_public_read" ON "ProductVariant"
  FOR SELECT
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1
      FROM "Product" p
      JOIN "Merchant" m ON m.id = p.merchant_id
      WHERE p.id = "ProductVariant".product_id
        AND p.status = 'ACTIVE'
        AND m.status = 'APPROVED'
    )
  );

-- ProductImage --------------------------------------------------------------
DROP POLICY IF EXISTS "product_image_tenant_and_public" ON "ProductImage";
DROP POLICY IF EXISTS "product_image_tenant_access" ON "ProductImage";
DROP POLICY IF EXISTS "product_image_public_read" ON "ProductImage";

CREATE POLICY "product_image_tenant_access" ON "ProductImage"
  FOR ALL
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  )
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "product_image_public_read" ON "ProductImage"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM "Product" p
      JOIN "Merchant" m ON m.id = p.merchant_id
      WHERE p.id = "ProductImage".product_id
        AND p.status = 'ACTIVE'
        AND m.status = 'APPROVED'
    )
  );

-- Merchant ------------------------------------------------------------------
DROP POLICY IF EXISTS "merchant_member_access" ON "Merchant";
DROP POLICY IF EXISTS "merchant_member_read" ON "Merchant";

CREATE POLICY "merchant_member_read" ON "Merchant"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR EXISTS (
      SELECT 1
      FROM "MerchantMember" mm
      WHERE mm.merchant_id = "Merchant".id
        AND mm.user_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    )
  );

DROP POLICY IF EXISTS "merchant_tenant_isolation" ON "Merchant";
DROP POLICY IF EXISTS "merchant_tenant_access" ON "Merchant";

CREATE POLICY "merchant_tenant_access" ON "Merchant"
  FOR ALL
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  )
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

-- MerchantMember ------------------------------------------------------------
DROP POLICY IF EXISTS "merchant_member_row_access" ON "MerchantMember";
DROP POLICY IF EXISTS "merchant_member_tenant_isolation" ON "MerchantMember";
DROP POLICY IF EXISTS "merchant_member_self_read" ON "MerchantMember";
DROP POLICY IF EXISTS "merchant_member_admin_write" ON "MerchantMember";

CREATE POLICY "merchant_member_self_read" ON "MerchantMember"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR user_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
  );

CREATE POLICY "merchant_member_admin_write" ON "MerchantMember"
  FOR ALL
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true)
  WITH CHECK ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- Order ---------------------------------------------------------------------
DROP POLICY IF EXISTS "order_customer" ON "Order";
DROP POLICY IF EXISTS "order_select" ON "Order";
DROP POLICY IF EXISTS "order_customer_insert" ON "Order";
DROP POLICY IF EXISTS "order_admin_write" ON "Order";

CREATE POLICY "order_select" ON "Order"
  FOR SELECT
  USING (
    customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "order_customer_insert" ON "Order"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      AND status = 'PENDING_PAYMENT'
    )
  );

CREATE POLICY "order_admin_write" ON "Order"
  FOR ALL
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true)
  WITH CHECK ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- MerchantOrder -------------------------------------------------------------
DROP POLICY IF EXISTS "merchant_order_tenant_or_customer" ON "MerchantOrder";
DROP POLICY IF EXISTS "merchant_order_select" ON "MerchantOrder";
DROP POLICY IF EXISTS "merchant_order_insert" ON "MerchantOrder";
DROP POLICY IF EXISTS "merchant_order_update" ON "MerchantOrder";
DROP POLICY IF EXISTS "merchant_order_admin_delete" ON "MerchantOrder";

CREATE POLICY "merchant_order_select" ON "MerchantOrder"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR EXISTS (
      SELECT 1
      FROM "Order" o
      WHERE o.id = "MerchantOrder".order_id
        AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    )
  );

CREATE POLICY "merchant_order_insert" ON "MerchantOrder"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "merchant_order_update" ON "MerchantOrder"
  FOR UPDATE
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  )
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "merchant_order_admin_delete" ON "MerchantOrder"
  FOR DELETE
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- OrderItem -----------------------------------------------------------------
DROP POLICY IF EXISTS "order_item_tenant_or_customer" ON "OrderItem";
DROP POLICY IF EXISTS "order_item_select" ON "OrderItem";
DROP POLICY IF EXISTS "order_item_insert" ON "OrderItem";

CREATE POLICY "order_item_select" ON "OrderItem"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR EXISTS (
      SELECT 1
      FROM "Order" o
      WHERE o.id = "OrderItem".order_id
        AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    )
  );

CREATE POLICY "order_item_insert" ON "OrderItem"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

-- OrderStatusHistory: append-only ------------------------------------------
DROP POLICY IF EXISTS "order_status_history_access" ON "OrderStatusHistory";
DROP POLICY IF EXISTS "order_status_history_select" ON "OrderStatusHistory";
DROP POLICY IF EXISTS "order_status_history_insert" ON "OrderStatusHistory";

CREATE POLICY "order_status_history_select" ON "OrderStatusHistory"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      entity_type = 'Order'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "OrderStatusHistory".entity_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      )
    )
    OR (
      entity_type = 'MerchantOrder'
      AND (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = (
        SELECT mo.merchant_id
        FROM "MerchantOrder" mo
        WHERE mo.id = "OrderStatusHistory".entity_id
      )
    )
  );

CREATE POLICY "order_status_history_insert" ON "OrderStatusHistory"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      entity_type = 'Order'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "OrderStatusHistory".entity_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      )
    )
    OR (
      entity_type = 'MerchantOrder'
      AND (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = (
        SELECT mo.merchant_id
        FROM "MerchantOrder" mo
        WHERE mo.id = "OrderStatusHistory".entity_id
      )
    )
  );

-- OutboxEvent ---------------------------------------------------------------
DROP POLICY IF EXISTS "outbox_event_access" ON "OutboxEvent";
DROP POLICY IF EXISTS "outbox_event_select" ON "OutboxEvent";
DROP POLICY IF EXISTS "outbox_event_insert" ON "OutboxEvent";
DROP POLICY IF EXISTS "outbox_event_admin_update" ON "OutboxEvent";
DROP POLICY IF EXISTS "outbox_event_admin_delete" ON "OutboxEvent";

CREATE POLICY "outbox_event_select" ON "OutboxEvent"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      aggregate_type = 'Order'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "OutboxEvent".aggregate_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      )
    )
  );

CREATE POLICY "outbox_event_insert" ON "OutboxEvent"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      aggregate_type = 'Order'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "OutboxEvent".aggregate_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      )
    )
  );

CREATE POLICY "outbox_event_admin_update" ON "OutboxEvent"
  FOR UPDATE
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true)
  WITH CHECK ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

CREATE POLICY "outbox_event_admin_delete" ON "OutboxEvent"
  FOR DELETE
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- Payment -------------------------------------------------------------------
DROP POLICY IF EXISTS "payment_customer" ON "Payment";
DROP POLICY IF EXISTS "payment_select" ON "Payment";
DROP POLICY IF EXISTS "payment_customer_insert" ON "Payment";
DROP POLICY IF EXISTS "payment_customer_pending_update" ON "Payment";
DROP POLICY IF EXISTS "payment_admin_write" ON "Payment";

CREATE POLICY "payment_select" ON "Payment"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR EXISTS (
      SELECT 1
      FROM "Order" o
      WHERE o.id = "Payment".order_id
        AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    )
  );

CREATE POLICY "payment_customer_insert" ON "Payment"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      status = 'PENDING'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "Payment".order_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
          AND o.total_minor = "Payment".amount_minor
          AND o.currency = "Payment".currency
      )
    )
  );

CREATE POLICY "payment_customer_pending_update" ON "Payment"
  FOR UPDATE
  USING (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      status = 'PENDING'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "Payment".order_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
      )
    )
  )
  WITH CHECK (
    (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
    OR (
      status = 'PENDING'
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o.id = "Payment".order_id
          AND o.customer_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
          AND o.total_minor = "Payment".amount_minor
          AND o.currency = "Payment".currency
      )
    )
  );

CREATE POLICY "payment_admin_write" ON "Payment"
  FOR ALL
  USING ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true)
  WITH CHECK ((NULLIF(current_setting('app.is_admin', true), ''))::boolean = true);

-- StockMovement: append-only ------------------------------------------------
DROP POLICY IF EXISTS "stock_movement_tenant" ON "StockMovement";
DROP POLICY IF EXISTS "stock_movement_select" ON "StockMovement";
DROP POLICY IF EXISTS "stock_movement_insert" ON "StockMovement";

CREATE POLICY "stock_movement_select" ON "StockMovement"
  FOR SELECT
  USING (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

CREATE POLICY "stock_movement_insert" ON "StockMovement"
  FOR INSERT
  WITH CHECK (
    (NULLIF(current_setting('app.current_merchant_id', true), ''))::uuid = merchant_id
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

-- Notification --------------------------------------------------------------
DROP POLICY IF EXISTS "notification_owner_delete" ON "Notification";

CREATE POLICY "notification_owner_delete" ON "Notification"
  FOR DELETE
  USING (
    user_id = (NULLIF(current_setting('app.current_user_id', true), ''))::uuid
    OR (NULLIF(current_setting('app.is_admin', true), ''))::boolean = true
  );

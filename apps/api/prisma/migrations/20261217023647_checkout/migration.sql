-- NOTE (M7 hand review): Prisma proposed dropping FileAsset_created_by_fkey,
-- ProductImage_file_id_fkey and the InventoryItem.variant_id default because
-- the schema does not model those FKs/defaults (pre-existing drift, OPEN-DB-4).
-- Those statements were removed here to preserve the integrity created by the
-- already-applied catalog/inventory migrations.

-- CreateTable
CREATE TABLE "Address" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "label" TEXT,
    "recipient_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postal_code" TEXT,
    "country" TEXT NOT NULL DEFAULT 'PK',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "currency" TEXT NOT NULL,
    "subtotal_minor" INTEGER NOT NULL,
    "shipping_minor" INTEGER NOT NULL DEFAULT 0,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "total_minor" INTEGER NOT NULL,
    "shipping_address" JSONB NOT NULL,
    "placed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantOrder" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "subtotal_minor" INTEGER NOT NULL,
    "shipping_minor" INTEGER NOT NULL DEFAULT 0,
    "commission_minor" INTEGER NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "payout_minor" INTEGER NOT NULL,
    "carrier" TEXT,
    "tracking_number" TEXT,
    "shipped_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "merchant_order_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "product_title" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '{}',
    "unit_price_minor" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT NOT NULL,
    "actor_id" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'FAKE',
    "provider_payment_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "failure_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "response_status" INTEGER,
    "response_body" JSONB,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "trace_context" JSONB NOT NULL DEFAULT '{}',
    "published_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Address_user_id_idx" ON "Address"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "Order_order_number_key" ON "Order"("order_number");

-- CreateIndex
CREATE INDEX "Order_customer_id_idx" ON "Order"("customer_id");

-- CreateIndex
CREATE INDEX "Order_status_idx" ON "Order"("status");

-- CreateIndex
CREATE INDEX "MerchantOrder_merchant_id_idx" ON "MerchantOrder"("merchant_id");

-- CreateIndex
CREATE INDEX "MerchantOrder_status_idx" ON "MerchantOrder"("status");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantOrder_order_id_merchant_id_key" ON "MerchantOrder"("order_id", "merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantOrder_id_order_id_merchant_id_key" ON "MerchantOrder"("id", "order_id", "merchant_id");

-- CreateIndex
CREATE INDEX "OrderItem_order_id_idx" ON "OrderItem"("order_id");

-- CreateIndex
CREATE INDEX "OrderItem_merchant_order_id_idx" ON "OrderItem"("merchant_order_id");

-- CreateIndex
CREATE INDEX "OrderItem_merchant_id_idx" ON "OrderItem"("merchant_id");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_entity_type_entity_id_idx" ON "OrderStatusHistory"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_created_at_idx" ON "OrderStatusHistory"("created_at");

-- CreateIndex
CREATE INDEX "Payment_order_id_idx" ON "Payment"("order_id");

-- CreateIndex
CREATE INDEX "IdempotencyKey_expires_at_idx" ON "IdempotencyKey"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_user_id_scope_key_key" ON "IdempotencyKey"("user_id", "scope", "key");

-- CreateIndex
CREATE INDEX "OutboxEvent_published_at_idx" ON "OutboxEvent"("published_at");

-- CreateIndex
CREATE INDEX "OutboxEvent_aggregate_type_aggregate_id_idx" ON "OutboxEvent"("aggregate_type", "aggregate_id");

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Address" ADD CONSTRAINT "Address_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantOrder" ADD CONSTRAINT "MerchantOrder_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantOrder" ADD CONSTRAINT "MerchantOrder_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_merchant_order_id_order_id_merchant_id_fkey" FOREIGN KEY ("merchant_order_id", "order_id", "merchant_id") REFERENCES "MerchantOrder"("id", "order_id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variant_id_merchant_id_fkey" FOREIGN KEY ("variant_id", "merchant_id") REFERENCES "ProductVariant"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- M7 hand-reviewed additions (ADR-0002: SQL Prisma cannot express)
-- =====================================================================

-- Order numbers: MH-<seq>. Sequence allocation is race-free under
-- concurrent checkout; uniqueness is backstopped by Order_order_number_key.
CREATE SEQUENCE IF NOT EXISTS "order_number_seq" START WITH 10000;

-- Status / amount CHECK constraints (state machines and money invariants).
ALTER TABLE "Order" ADD CONSTRAINT "Order_status_check" CHECK ("status" IN ('PENDING_PAYMENT', 'PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'PAYMENT_FAILED'));
ALTER TABLE "Order" ADD CONSTRAINT "Order_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "Order" ADD CONSTRAINT "Order_amounts_check" CHECK ("subtotal_minor" >= 0 AND "shipping_minor" >= 0 AND "discount_minor" >= 0 AND "total_minor" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_total_check" CHECK ("total_minor" = "subtotal_minor" + "shipping_minor" - "discount_minor");

ALTER TABLE "MerchantOrder" ADD CONSTRAINT "MerchantOrder_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'));
ALTER TABLE "MerchantOrder" ADD CONSTRAINT "MerchantOrder_amounts_check" CHECK ("subtotal_minor" >= 0 AND "shipping_minor" >= 0 AND "commission_minor" >= 0 AND "payout_minor" >= 0);
ALTER TABLE "MerchantOrder" ADD CONSTRAINT "MerchantOrder_commission_bps_check" CHECK ("commission_bps" BETWEEN 0 AND 10000);

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_amounts_check" CHECK ("unit_price_minor" >= 0 AND "line_total_minor" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_line_total_check" CHECK ("line_total_minor" = "unit_price_minor" * "quantity");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_status_check" CHECK ("status" IN ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUND_REQUIRED'));
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_check" CHECK ("amount_minor" >= 0);

ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_state_check" CHECK ("state" IN ('IN_PROGRESS', 'DONE'));

ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_entity_type_check" CHECK ("entity_type" IN ('Order', 'MerchantOrder'));

-- At most one default address per user.
CREATE UNIQUE INDEX IF NOT EXISTS "Address_one_default_per_user"
    ON "Address" ("user_id") WHERE "is_default";

-- Enable RLS + FORCE on the new tables (ADR-0003).
ALTER TABLE "Address" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Address" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" FORCE ROW LEVEL SECURITY;
ALTER TABLE "MerchantOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MerchantOrder" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrderStatusHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderStatusHistory" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Payment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "IdempotencyKey" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IdempotencyKey" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OutboxEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OutboxEvent" FORCE ROW LEVEL SECURITY;

-- Address: owner or admin.
CREATE POLICY "address_owner" ON "Address"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

-- Order: the customer who placed it, or admin. (Merchant access to parent
-- order data for fulfilment is OPEN-RLS-4 and arrives with M10.)
CREATE POLICY "order_customer" ON "Order"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

-- MerchantOrder: its merchant, the ordering customer, or admin.
CREATE POLICY "merchant_order_tenant_or_customer" ON "MerchantOrder"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "MerchantOrder"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "MerchantOrder"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- OrderItem: its merchant, the ordering customer, or admin.
CREATE POLICY "order_item_tenant_or_customer" ON "OrderItem"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "OrderItem"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "OrderItem"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- OrderStatusHistory: follows the order/merchant-order it describes.
CREATE POLICY "order_status_history_access" ON "OrderStatusHistory"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR (
            "entity_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OrderStatusHistory"."entity_id"
                AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
        OR (
            "entity_type" = 'MerchantOrder'
            AND EXISTS (
                SELECT 1 FROM "MerchantOrder" mo
                WHERE mo."id" = "OrderStatusHistory"."entity_id"
                AND (
                    mo."merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
                    OR EXISTS (
                        SELECT 1 FROM "Order" o
                        WHERE o."id" = mo."order_id"
                        AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                    )
                )
            )
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR (
            "entity_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OrderStatusHistory"."entity_id"
                AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
        OR (
            "entity_type" = 'MerchantOrder'
            AND EXISTS (
                SELECT 1 FROM "MerchantOrder" mo
                WHERE mo."id" = "OrderStatusHistory"."entity_id"
                AND (
                    mo."merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
                    OR EXISTS (
                        SELECT 1 FROM "Order" o
                        WHERE o."id" = mo."order_id"
                        AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                    )
                )
            )
        )
    );

-- Payment: the ordering customer or admin. (Webhook processing arrives in M8
-- and will need its own decided cross-tenant path, OPEN-RLS-2.)
CREATE POLICY "payment_customer" ON "Payment"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "Payment"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "Payment"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- IdempotencyKey: the claiming user or admin.
CREATE POLICY "idempotency_key_owner" ON "IdempotencyKey"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

-- OutboxEvent: admins read all; a customer may write/read only events for
-- their own orders (checkout writes ORDER_PLACED inside its transaction).
CREATE POLICY "outbox_event_access" ON "OutboxEvent"
    USING (
        current_setting('app.is_admin', true)::boolean = true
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
        current_setting('app.is_admin', true)::boolean = true
        OR (
            "aggregate_type" = 'Order'
            AND EXISTS (
                SELECT 1 FROM "Order" o
                WHERE o."id" = "OutboxEvent"."aggregate_id"
                AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        )
    );

-- Extend InventoryItem access for checkout: the customer whose cart holds
-- the variant may read/update the stock row (conditional reservation)
-- inside the checkout transaction. Bounded by the customer's own cart.
DROP POLICY IF EXISTS "inventory_item_tenant" ON "InventoryItem";
CREATE POLICY "inventory_item_tenant" ON "InventoryItem"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "CartItem" ci
            JOIN "Cart" c ON c."id" = ci."cart_id"
            WHERE ci."variant_id" = "InventoryItem"."variant_id"
            AND c."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "CartItem" ci
            JOIN "Cart" c ON c."id" = ci."cart_id"
            WHERE ci."variant_id" = "InventoryItem"."variant_id"
            AND c."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- Extend InventoryReservation access for checkout: the ordering customer
-- may insert reservations for their own order.
DROP POLICY IF EXISTS "inventory_reservation_tenant" ON "InventoryReservation";
CREATE POLICY "inventory_reservation_tenant" ON "InventoryReservation"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            JOIN "InventoryItem" ii ON ii."variant_id" = pv."id"
            WHERE pv."id" = "InventoryReservation"."variant_id"
            AND ii."merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        )
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "InventoryReservation"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            JOIN "InventoryItem" ii ON ii."variant_id" = pv."id"
            WHERE pv."id" = "InventoryReservation"."variant_id"
            AND ii."merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        )
        OR EXISTS (
            SELECT 1 FROM "Order" o
            WHERE o."id" = "InventoryReservation"."order_id"
            AND o."customer_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    );

-- APPROVED merchants are publicly readable (storefront shop identity and
-- checkout commission/status lookups). Writes remain admin-only.
DROP POLICY IF EXISTS "merchant_member_access" ON "Merchant";
CREATE POLICY "merchant_member_access" ON "Merchant"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "status" = 'APPROVED'
        OR EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "Merchant"."id"
            AND mm."user_id" = current_setting('app.current_user_id', true)::uuid
        )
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
GRANT SELECT, INSERT, UPDATE, DELETE ON "Address", "Order", "MerchantOrder", "OrderItem", "OrderStatusHistory", "Payment", "IdempotencyKey", "OutboxEvent" TO markethub_app;
GRANT USAGE ON SEQUENCE "order_number_seq" TO markethub_app;

-- Add composite unique key on ProductVariant for composite FK references.
CREATE UNIQUE INDEX IF NOT EXISTS "ProductVariant_id_merchant_id_key" ON "ProductVariant"("id", "merchant_id");

-- CreateTable InventoryItem
CREATE TABLE IF NOT EXISTS "InventoryItem" (
    "variant_id" UUID NOT NULL DEFAULT uuidv7(),
    "merchant_id" UUID NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "low_stock_threshold" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("variant_id"),
    CONSTRAINT "InventoryItem_variant_id_merchant_id_fkey" FOREIGN KEY ("variant_id", "merchant_id") REFERENCES "ProductVariant"("id", "merchant_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "InventoryItem_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryItem_on_hand_reserved_check" CHECK ("on_hand" >= "reserved" AND "reserved" >= 0)
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryItem_variant_id_merchant_id_key" ON "InventoryItem"("variant_id", "merchant_id");
CREATE INDEX IF NOT EXISTS "InventoryItem_merchant_id_idx" ON "InventoryItem"("merchant_id");

-- CreateTable StockMovement
CREATE TABLE IF NOT EXISTS "StockMovement" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" UUID,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StockMovement_variant_id_merchant_id_fkey" FOREIGN KEY ("variant_id", "merchant_id") REFERENCES "ProductVariant"("id", "merchant_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_reason_check" CHECK ("reason" IN ('RECEIVE', 'SALE', 'ADJUSTMENT', 'CANCELLATION'))
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StockMovement_variant_id_merchant_id_idx" ON "StockMovement"("variant_id", "merchant_id");
CREATE INDEX IF NOT EXISTS "StockMovement_merchant_id_idx" ON "StockMovement"("merchant_id");
CREATE INDEX IF NOT EXISTS "StockMovement_created_at_idx" ON "StockMovement"("created_at");

-- CreateTable Cart
CREATE TABLE IF NOT EXISTS "Cart" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID,
    "guest_token" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Cart_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Cart_identity_check" CHECK (("user_id" IS NOT NULL) <> ("guest_token" IS NOT NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Cart_guest_token_key" ON "Cart"("guest_token");
CREATE INDEX IF NOT EXISTS "Cart_user_id_idx" ON "Cart"("user_id");

-- CreateTable CartItem
CREATE TABLE IF NOT EXISTS "CartItem" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "cart_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "price_when_added_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CartItem_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CartItem_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CartItem_cart_id_variant_id_key" ON "CartItem"("cart_id", "variant_id");
CREATE INDEX IF NOT EXISTS "CartItem_cart_id_idx" ON "CartItem"("cart_id");
CREATE INDEX IF NOT EXISTS "CartItem_variant_id_idx" ON "CartItem"("variant_id");

-- CreateTable InventoryReservation
CREATE TABLE IF NOT EXISTS "InventoryReservation" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'HELD',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryReservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InventoryReservation_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryReservation_status_check" CHECK ("status" IN ('HELD', 'COMMITTED', 'RELEASED', 'EXPIRED'))
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InventoryReservation_variant_id_idx" ON "InventoryReservation"("variant_id");
CREATE INDEX IF NOT EXISTS "InventoryReservation_order_id_idx" ON "InventoryReservation"("order_id");
CREATE INDEX IF NOT EXISTS "InventoryReservation_status_idx" ON "InventoryReservation"("status");

-- Enable RLS on inventory and cart tables (merchant-owned or user-scoped)
ALTER TABLE "InventoryItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InventoryItem" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StockMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockMovement" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Cart" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Cart" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CartItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CartItem" FORCE ROW LEVEL SECURITY;
ALTER TABLE "InventoryReservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InventoryReservation" FORCE ROW LEVEL SECURITY;

-- InventoryItem: merchant members and admins see their merchant's stock.
DROP POLICY IF EXISTS "inventory_item_tenant" ON "InventoryItem";
CREATE POLICY "inventory_item_tenant" ON "InventoryItem"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- StockMovement: merchant members and admins see their merchant's movements.
DROP POLICY IF EXISTS "stock_movement_tenant" ON "StockMovement";
CREATE POLICY "stock_movement_tenant" ON "StockMovement"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- Cart: owners see their own carts; guest carts are keyed by guest_token.
DROP POLICY IF EXISTS "cart_owner" ON "Cart";
CREATE POLICY "cart_owner" ON "Cart"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = current_setting('app.current_user_id', true)::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = current_setting('app.current_user_id', true)::uuid
    );

-- CartItem: accessible via the parent cart's tenant policy.
DROP POLICY IF EXISTS "cart_item_tenant" ON "CartItem";
CREATE POLICY "cart_item_tenant" ON "CartItem"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "Cart" c
            WHERE c."id" = "CartItem"."cart_id"
            AND c."user_id" = current_setting('app.current_user_id', true)::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "Cart" c
            WHERE c."id" = "CartItem"."cart_id"
            AND c."user_id" = current_setting('app.current_user_id', true)::uuid
        )
    );

-- InventoryReservation: scoped through variant's merchant context.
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
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            JOIN "InventoryItem" ii ON ii."variant_id" = pv."id"
            WHERE pv."id" = "InventoryReservation"."variant_id"
            AND ii."merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        )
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
GRANT SELECT, INSERT, UPDATE, DELETE ON "InventoryItem", "StockMovement", "Cart", "CartItem", "InventoryReservation" TO markethub_app;

-- CreateTable Category
CREATE TABLE "Category" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Category_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
CREATE INDEX "Category_parent_id_idx" ON "Category"("parent_id");
CREATE INDEX "Category_archived_at_idx" ON "Category"("archived_at");

-- CreateTable Product
CREATE TABLE "Product" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "merchant_id" UUID NOT NULL,
    "category_id" UUID,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "search_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Product_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Product_status_check" CHECK ("status" IN ('DRAFT', 'ACTIVE', 'ARCHIVED'))
);

-- CreateIndex
CREATE UNIQUE INDEX "Product_merchant_id_slug_key" ON "Product"("merchant_id", "slug");
CREATE INDEX "Product_merchant_id_idx" ON "Product"("merchant_id");
CREATE INDEX "Product_category_id_idx" ON "Product"("category_id");
CREATE INDEX "Product_status_idx" ON "Product"("status");

-- CreateTable ProductVariant
CREATE TABLE "ProductVariant" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '{}',
    "price_minor" INTEGER NOT NULL,
    "compare_at_minor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "weight_grams" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductVariant_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductVariant_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductVariant_price_minor_check" CHECK ("price_minor" >= 0),
    CONSTRAINT "ProductVariant_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$')
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_merchant_id_sku_key" ON "ProductVariant"("merchant_id", "sku");
CREATE INDEX "ProductVariant_product_id_idx" ON "ProductVariant"("product_id");
CREATE INDEX "ProductVariant_merchant_id_idx" ON "ProductVariant"("merchant_id");

-- CreateTable FileAsset
CREATE TABLE "FileAsset" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "merchant_id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "variants" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileAsset_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FileAsset_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FileAsset_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FileAsset_status_check" CHECK ("status" IN ('PENDING', 'VALIDATED', 'REJECTED')),
    CONSTRAINT "FileAsset_size_bytes_check" CHECK ("size_bytes" >= 0)
);

-- CreateIndex
CREATE INDEX "FileAsset_merchant_id_idx" ON "FileAsset"("merchant_id");
CREATE INDEX "FileAsset_status_idx" ON "FileAsset"("status");

-- CreateTable ProductImage
CREATE TABLE "ProductImage" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "alt_text" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductImage_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProductImage_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductImage_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "FileAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ProductImage_product_id_idx" ON "ProductImage"("product_id");
CREATE INDEX "ProductImage_merchant_id_idx" ON "ProductImage"("merchant_id");

-- Enable RLS on catalog tables (merchant-owned or platform-wide admin-managed)
ALTER TABLE "Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Category" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Product" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ProductVariant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductVariant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ProductImage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductImage" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FileAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FileAsset" FORCE ROW LEVEL SECURITY;

-- Category: platform-wide, admin-managed. Everyone reads active categories; only admins write.
CREATE POLICY "category_read_active_and_admin" ON "Category"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "archived_at" IS NULL
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
    );

-- Product: merchant members see their merchant's products; everyone reads active products of approved merchants; writes are admin or same merchant.
CREATE POLICY "product_tenant_and_public" ON "Product"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR (
            "status" = 'ACTIVE'
            AND EXISTS (
                SELECT 1 FROM "Merchant" m
                WHERE m."id" = "Product"."merchant_id"
                AND m."status" = 'APPROVED'
            )
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- ProductVariant: same tenant rules; active variants of active products of approved merchants are publicly readable.
CREATE POLICY "product_variant_tenant_and_public" ON "ProductVariant"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR (
            "is_active" = true
            AND EXISTS (
                SELECT 1 FROM "Product" p
                JOIN "Merchant" m ON m."id" = p."merchant_id"
                WHERE p."id" = "ProductVariant"."product_id"
                AND p."status" = 'ACTIVE'
                AND m."status" = 'APPROVED'
            )
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- ProductImage: images of active products of approved merchants are publicly readable.
CREATE POLICY "product_image_tenant_and_public" ON "ProductImage"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
        OR EXISTS (
            SELECT 1 FROM "Product" p
            JOIN "Merchant" m ON m."id" = p."merchant_id"
            WHERE p."id" = "ProductImage"."product_id"
            AND p."status" = 'ACTIVE'
            AND m."status" = 'APPROVED'
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- FileAsset: merchant members and admins only; files are not public until validated (M5).
CREATE POLICY "file_asset_tenant" ON "FileAsset"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "merchant_id" = NULLIF(current_setting('app.current_merchant_id', true), '')::uuid
    );

-- Create the non-owner application role if it does not exist yet.
-- Migrations run as markethub_owner; the API connects as markethub_app.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_app') THEN
        CREATE ROLE markethub_app LOGIN;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO markethub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Category", "Product", "ProductVariant", "ProductImage", "FileAsset" TO markethub_app;

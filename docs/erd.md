# MarketHub — Entity Relationship Diagram

**Stage:** M0 (discovery documents only)
**Sources:** `docs/prd.md`, `docs/user-stories.md`, and `markethub-mentor-prompt.md`
**Scope:** All 26 persistent entities named in the project specification. No additional entities are introduced.

This is a logical ER diagram, not SQL, a Prisma schema, or a migration. It shows ownership, cardinality and the important uniqueness rules described in the specification. Database-enforced CHECK constraints, composite unique indexes and row-level security policies are noted in prose because Mermaid ER cannot express them directly.

## Cardinality notation

| Left | Right | Meaning |
|---|---|---|
| `\|o` | `o\|` | Zero or one |
| `\|\|` | `\|\|` | Exactly one |
| `}o` | `o{` | Zero or many |
| `}\|` | `\|{` | One or many |

Relationships are written principal → dependent. For example, `ORDER ||--|{ MERCHANT_ORDER` reads: one Order has one or many MerchantOrders, and each MerchantOrder belongs to exactly one Order. A persisted Order must contain at least one MerchantOrder; the checkout transaction enforces that invariant by creating one per merchant in the cart.

## Diagram

```mermaid
erDiagram
    USER {
        uuid id PK
        text email UK "case-insensitive unique"
        text password_hash
        text full_name
        text phone
        text platform_role "CUSTOMER or ADMIN"
        timestamptz email_verified_at
        text status
    }

    REFRESH_TOKEN {
        uuid id PK
        uuid user_id FK
        uuid family_id "groups rotated tokens; not an FK"
        text token_hash
        timestamptz expires_at
        timestamptz rotated_at
        timestamptz revoked_at
        text user_agent
        text ip
    }

    USER_TOKEN {
        uuid id PK
        uuid user_id FK
        text type "VERIFY_EMAIL or RESET_PASSWORD"
        text token_hash
        timestamptz expires_at
        timestamptz used_at
    }

    ADDRESS {
        uuid id PK
        uuid user_id FK
        text label
        text recipient_name
        text phone
        text line1
        text line2
        text city
        text province
        text postal_code
        text country
        boolean is_default
    }

    MERCHANT {
        uuid id PK
        text slug UK
        text name
        text description
        uuid logo_file_id FK
        text status "PENDING, APPROVED, REJECTED or SUSPENDED"
        integer commission_bps
        text contact_email
        text contact_phone
        uuid reviewed_by FK
        timestamptz reviewed_at
        text rejection_reason
    }

    MERCHANT_MEMBER {
        uuid id PK
        uuid merchant_id FK "UNIQUE(merchant_id, user_id)"
        uuid user_id FK "UNIQUE(merchant_id, user_id)"
        text role "OWNER or STAFF"
    }

    CATEGORY {
        uuid id PK
        uuid parent_id FK "nullable self-reference"
        text name
        text slug
        integer position
        timestamptz archived_at "nullable; NULL = active, NOT NULL = archived"
    }

    PRODUCT {
        uuid id PK
        uuid merchant_id FK
        uuid category_id FK
        text title
        text slug
        text description
        text status "DRAFT, ACTIVE or ARCHIVED"
        jsonb attributes
        integer search_version
    }

    PRODUCT_VARIANT {
        uuid id PK
        uuid product_id FK "composite (product_id, merchant_id) -> PRODUCT(id, merchant_id)"
        uuid merchant_id FK "composite owner key"
        text sku "UNIQUE(merchant_id, sku)"
        jsonb options
        bigint price_minor
        bigint compare_at_minor
        text currency "three-letter code"
        integer weight_grams
        boolean is_active
    }

    PRODUCT_IMAGE {
        uuid id PK
        uuid product_id FK "composite (product_id, merchant_id) -> PRODUCT(id, merchant_id)"
        uuid merchant_id FK "composite owner key"
        uuid file_id FK "composite (file_id, merchant_id) -> FILE_ASSET(id, merchant_id)"
        integer position
        text alt_text
    }

    FILE_ASSET {
        uuid id PK
        uuid merchant_id FK
        uuid created_by FK
        text bucket
        text object_key
        text content_type
        bigint size_bytes
        text status "PENDING, VALIDATED or REJECTED"
        jsonb variants
    }

    INVENTORY_ITEM {
        uuid variant_id PK "also composite FK (variant_id, merchant_id) -> PRODUCT_VARIANT(id, merchant_id)"
        uuid merchant_id FK "composite owner key"
        integer on_hand "CHECK on_hand >= reserved"
        integer reserved "CHECK reserved >= 0"
        integer low_stock_threshold
        integer version
    }

    INVENTORY_RESERVATION {
        uuid id PK
        uuid variant_id FK
        uuid order_id FK
        integer quantity
        text status "HELD, COMMITTED, RELEASED or EXPIRED"
        timestamptz expires_at
    }

    STOCK_MOVEMENT {
        uuid id PK
        uuid variant_id FK "composite (variant_id, merchant_id) -> PRODUCT_VARIANT(id, merchant_id)"
        uuid merchant_id FK "composite owner key"
        integer delta
        text reason "RECEIVE, SALE, ADJUSTMENT or CANCELLATION"
        text ref_type
        uuid ref_id "polymorphic reference; no FK"
        uuid actor_id FK "nullable for system actions"
    }

    CART {
        uuid id PK
        uuid user_id FK "nullable for a guest cart"
        text guest_token UK "nullable; unique when present"
    }

    CART_ITEM {
        uuid id PK
        uuid cart_id FK "UNIQUE(cart_id, variant_id)"
        uuid variant_id FK "UNIQUE(cart_id, variant_id)"
        integer quantity
        bigint price_when_added_minor
    }

    ORDER {
        uuid id PK
        text order_number UK
        uuid customer_id FK
        text status
        text currency
        bigint subtotal_minor
        bigint shipping_minor
        bigint discount_minor
        bigint total_minor
        jsonb shipping_address "snapshot; no Address FK"
        timestamptz placed_at
        timestamptz expires_at
    }

    MERCHANT_ORDER {
        uuid id PK
        uuid order_id FK "UNIQUE(order_id, merchant_id)"
        uuid merchant_id FK "UNIQUE(order_id, merchant_id)"
        text status
        bigint subtotal_minor
        bigint shipping_minor
        bigint commission_minor
        integer commission_bps
        bigint payout_minor
        text carrier
        text tracking_number
        timestamptz shipped_at
        timestamptz delivered_at
    }

    ORDER_ITEM {
        uuid id PK
        uuid order_id FK
        uuid merchant_order_id FK
        uuid merchant_id FK "composite (merchant_order_id, order_id, merchant_id) -> MERCHANT_ORDER(id, order_id, merchant_id)"
        uuid variant_id FK "composite (variant_id, merchant_id) -> PRODUCT_VARIANT(id, merchant_id)"
        text product_title "snapshot"
        text sku "snapshot"
        jsonb options "snapshot"
        bigint unit_price_minor "snapshot"
        integer quantity
        bigint line_total_minor "snapshot"
    }

    ORDER_STATUS_HISTORY {
        uuid id PK
        text entity_type "Order or MerchantOrder"
        uuid entity_id "polymorphic reference; no FK"
        text from_status
        text to_status
        uuid actor_id FK "system-transition representation OPEN-SM-10"
        text reason
        timestamptz created_at "transition timestamp"
    }

    PAYMENT {
        uuid id PK
        uuid order_id FK
        text provider
        text provider_payment_id
        text status "PENDING, SUCCEEDED, FAILED or REFUND_REQUIRED"
        bigint amount_minor
        text currency
        text idempotency_key
        text failure_code
    }

    PAYMENT_EVENT {
        uuid id PK
        text provider
        text provider_event_id "UNIQUE(provider, provider_event_id)"
        text type
        jsonb payload
        timestamptz received_at
        timestamptz processed_at
    }

    IDEMPOTENCY_KEY {
        uuid id PK
        uuid user_id FK
        text scope
        text key "UNIQUE(user_id, scope, key)"
        text request_hash
        text state "IN_PROGRESS or DONE"
        integer response_status
        jsonb response_body
        timestamptz expires_at
    }

    OUTBOX_EVENT {
        uuid id PK
        text aggregate_type
        uuid aggregate_id "polymorphic reference; no FK"
        text type
        jsonb payload
        jsonb trace_context
        timestamptz published_at
        integer attempts
    }

    NOTIFICATION {
        uuid id PK
        uuid user_id FK
        text type
        jsonb payload
        timestamptz read_at
    }

    AUDIT_LOG {
        uuid id PK
        uuid actor_id FK "nullable for system actions"
        text action
        text entity_type
        uuid entity_id "polymorphic reference; no FK"
        jsonb before
        jsonb after
        text ip
        text request_id
    }

    %% Identity and access
    USER ||--o{ REFRESH_TOKEN : "owns"
    USER ||--o{ USER_TOKEN : "receives"
    USER ||--o{ ADDRESS : "owns"
    USER ||--o{ MERCHANT_MEMBER : "joins"
    MERCHANT ||--o{ MERCHANT_MEMBER : "has members"
    USER |o--o{ MERCHANT : "reviews"

    %% Catalog, files and tenancy
    MERCHANT ||--o{ PRODUCT : "owns"
    MERCHANT ||--o{ PRODUCT_VARIANT : "owns"
    MERCHANT ||--o{ PRODUCT_IMAGE : "owns"
    MERCHANT ||--o{ FILE_ASSET : "owns"
    USER ||--o{ FILE_ASSET : "creates"
    MERCHANT |o--o| FILE_ASSET : "uses as logo"
    FILE_ASSET ||--o{ PRODUCT_IMAGE : "backs"
    CATEGORY |o--o{ CATEGORY : "parent of"
    CATEGORY ||--o{ PRODUCT : "classifies"
    PRODUCT ||--o{ PRODUCT_VARIANT : "has"
    PRODUCT ||--o{ PRODUCT_IMAGE : "has"

    %% Inventory and cart
    PRODUCT_VARIANT ||--o| INVENTORY_ITEM : "has stock record"
    MERCHANT ||--o{ INVENTORY_ITEM : "owns"
    PRODUCT_VARIANT ||--o{ INVENTORY_RESERVATION : "reserved in"
    ORDER ||--o{ INVENTORY_RESERVATION : "holds"
    PRODUCT_VARIANT ||--o{ STOCK_MOVEMENT : "logs"
    MERCHANT ||--o{ STOCK_MOVEMENT : "owns"
    USER |o--o{ STOCK_MOVEMENT : "acts"
    USER |o--o{ CART : "owns"
    CART ||--o{ CART_ITEM : "contains"
    PRODUCT_VARIANT ||--o{ CART_ITEM : "added as"

    %% Checkout and orders
    USER ||--o{ ORDER : "places"
    ORDER ||--|{ MERCHANT_ORDER : "splits into"
    MERCHANT ||--o{ MERCHANT_ORDER : "fulfils"
    ORDER ||--o{ ORDER_ITEM : "contains"
    MERCHANT_ORDER ||--o{ ORDER_ITEM : "contains"
    MERCHANT ||--o{ ORDER_ITEM : "snapshots merchant"
    PRODUCT_VARIANT ||--o{ ORDER_ITEM : "snapshotted from"
    USER |o--o{ ORDER_STATUS_HISTORY : "acts"
    ORDER ||--o{ PAYMENT : "paid by"
    USER ||--o{ IDEMPOTENCY_KEY : "claims"

    %% Notifications and audit
    USER ||--o{ NOTIFICATION : "receives"
    USER |o--o{ AUDIT_LOG : "acts"
```

## Important relationships and design decisions

### Identity and access

- `User` is the authentication root. `platform_role` distinguishes `CUSTOMER` from `ADMIN`; merchant authority is not stored on the user.
- `MerchantMember` is the merchant-scoped join between `User` and `Merchant`, with role `OWNER` or `STAFF` and a unique `(merchant_id, user_id)` pair. This preserves the Merchant Owner / Merchant Staff distinction and allows one user to belong to more than one merchant.
- `RefreshToken.family_id` groups a rotation family. Only token hashes are stored. Reuse of an already-rotated token revokes the whole family, which is why the family is modelled explicitly rather than as a chain of foreign keys.
- `UserToken` is separate from `RefreshToken` because email verification and password reset are single-use, expiring tokens, not sessions.
- `Address` belongs to a `User`. An order does **not** reference `Address`; its shipping address is stored as a `shipping_address` JSON snapshot so later address edits cannot change a placed order.

### Merchant tenancy and ownership

- `Merchant` is the tenant root. `merchant_id` appears on `Product`, `ProductVariant`, `ProductImage`, `FileAsset`, `InventoryItem`, `StockMovement`, `MerchantOrder`, `OrderItem` and `MerchantMember`.
- `Category` is platform-wide catalogue data, Admin-managed, and intentionally has no `merchant_id`. Only Admins can create, edit, archive or delete categories. Merchant Owners, and any merchant user with product-edit permission, may select existing active categories (`archived_at IS NULL`) for their products, subject to that permission; Merchant Staff cannot edit products or assign categories, and no merchant role may create, edit, archive or delete categories. `archived_at IS NULL` means the category is active; `archived_at IS NOT NULL` means it is archived. An archived category cannot be selected for a new product or a new category assignment, while existing product-category relationships are retained and must not be deleted or detached by archiving. Category archiving is a flag update, not a seventh state machine. Deletion of a category referenced by products, child categories or other records is OPEN-CAT-2.
- `InventoryReservation` is listed in the specification without `merchant_id`; it is scoped through its `variant_id` and `order_id`. Adding a merchant key would be a schema decision, so it is not invented here.
- The diagram shows ownership, not enforcement. The approved tenancy model still requires PostgreSQL `FORCE ROW LEVEL SECURITY`, a non-owner application role, and transaction-local tenant context set with `set_config(name, value, true)`. Merchant access to the parent `Order` information needed for fulfilment is OPEN-RLS-4; multi-merchant checkout is OPEN-RLS-5; selecting an active merchant when a user has multiple memberships is OPEN-RLS-6. These are RLS design questions, not settled policy. The consolidated open-question index is `docs/open-questions.md`.
- `ProductVariant` carries both `product_id` and `merchant_id`. The pair `(product_id, merchant_id)` must identify the same merchant-owned `Product`; this is enforced by the composite foreign key described under “Integrity invariants requiring database enforcement”, not by the independent `product_id` and `merchant_id` foreign keys. The merchant key also supports direct tenant scoping and RLS.

### Catalog and files

- `Category` is a self-referencing tree through nullable `parent_id`; a category may have a parent and zero or many children. Archiving updates `Category.archived_at` only; it must not delete the category or remove any `Product.category_id` reference.
- `Product` has one owning merchant and one category. `ProductVariant` and `ProductImage` belong to both the product and the merchant; the `(product_id, merchant_id)` pair is database-enforced against `Product(id, merchant_id)`. `ProductImage` also enforces `(file_id, merchant_id)` against `FileAsset(id, merchant_id)` so an image cannot reference another merchant's file.
- SKU uniqueness is per merchant, not global: `UNIQUE(merchant_id, sku)`. The uniqueness scope for `Product.slug` and `Category.slug` is OPEN-CAT-1.
- `FileAsset` is merchant-owned and records its creator. `ProductImage` references the validated file; the relationship does not make all files public images. `Merchant.logo_file_id` is a separate nullable reference to a file asset. A merchant-owned `FileAsset` used as a logo must belong to the same merchant; V1 defines no platform-owned asset exception. The `logo_file_id` invariant requires database enforcement because it is cross-row (see “Integrity invariants requiring database enforcement”).
- `InventoryItem` is one-to-one with `ProductVariant`: `variant_id` is both its primary key and its foreign key to the variant. The pair `(variant_id, merchant_id)` must match the owning `ProductVariant(id, merchant_id)`; this is a composite foreign key, not an inference from the independent keys. Whether an `InventoryItem` is created with the variant or lazily is OPEN-INV-1.

### Cart, checkout and multi-shop orders

- `Cart.user_id` is nullable for a guest cart, and `guest_token` is nullable and unique when present. A cart has many `CartItem` rows; `(cart_id, variant_id)` is unique, so adding the same variant updates the existing line.
- `Order` is the customer-facing purchase. It has exactly one customer and many `MerchantOrder` rows, one per merchant in the cart.
- `MerchantOrder` has exactly one order and one merchant. Checkout creates one per merchant in the cart, and `UNIQUE(order_id, merchant_id)` prevents duplicate merchant orders for the same merchant on one order. It carries the merchant subtotal, shipping, commission (computed from a snapshotted `commission_bps`) and payout amounts for that shop. `commission_bps` is snapshotted at order time, so later changes to the merchant's commission rate cannot alter an existing order.
- `OrderItem` belongs to both the order and the merchant order. `product_title`, `sku`, `options`, `unit_price_minor` and `line_total_minor` are immutable snapshots; the `variant_id` and `merchant_id` preserve provenance without making the snapshot depend on later catalogue edits. The pair `(merchant_order_id, order_id, merchant_id)` must match the parent `MerchantOrder`, and `(variant_id, merchant_id)` must match the source `ProductVariant`; both are composite foreign keys described below.
- `Order.order_number` is unique. `Order.shipping_address` is a JSON snapshot, not a live address reference.
- `Payment` belongs to the order, not to an individual merchant order, because the customer pays once for the multi-shop order. Normal checkout creates one `PENDING` payment; the specification does not state a unique `order_id` constraint, so the diagram shows an order can have payment records without asserting a one-to-one rule. Whether an `Order` may have multiple `Payment` records, especially after `PAYMENT_FAILED` and a possible retry, is OPEN-PAY-7.
- `IdempotencyKey` is unique on `(user_id, scope, key)` and stores the request hash and replayed response. This is the database basis for one order and one payment on a double submit. `Payment.idempotency_key` is a stored reconciliation value; no foreign key to `IdempotencyKey` is specified. The required behavior when the same `(user_id, scope, key)` is reused with a different request body is OPEN-CHECKOUT-1.

### Reservations and stock

- `InventoryItem` enforces the availability invariant in the database: `CHECK (on_hand >= reserved AND reserved >= 0)`.
- `InventoryReservation` links one variant to one order and records quantity, status and `expires_at`. A reservation holds stock for 15 minutes and only moves `HELD` → `COMMITTED`, `RELEASED` or `EXPIRED`.
- `StockMovement` is append-only. It references the variant and merchant, records the delta and one of `RECEIVE`, `SALE`, `ADJUSTMENT` or `CANCELLATION`, and can record an actor. `(variant_id, merchant_id)` must match `ProductVariant(id, merchant_id)` through a composite foreign key. `ref_type` and `ref_id` are polymorphic, so there is deliberately no foreign-key edge for that reference.
- `InventoryItem.version` supports optimistic concurrency; checkout still uses conditional stock updates and row locks in a fixed order.

### Payments, events and asynchronous work

- Recovery if the API process dies after the checkout transaction commits but before `PaymentPort` is called is OPEN-PAY-6; no durable payment-initiation mechanism is decided here.
- `PaymentEvent` is unique on `(provider, provider_event_id)`. That uniqueness is the deduplication mechanism for replayed webhooks.
- There is no direct `payment_id` on `PaymentEvent` in the specification, so the diagram does not invent one. Correlation happens through the provider and its payment/event identifiers carried in the webhook payload.
- `OutboxEvent.aggregate_type` and `aggregate_id` form a polymorphic reference to the business aggregate. There is intentionally no foreign key: the outbox row is written in the same transaction as the business change, then relayed asynchronously.
- `OrderStatusHistory` uses `entity_type` and `entity_id` to cover both `Order` and `MerchantOrder` transitions; `actor_id` is the real foreign key. How system-generated transitions (payment webhook, expiry, reservation expiry) are represented — nullable actor, actor type, or a designated system user — is OPEN-SM-10 and is not decided here. `AuditLog` follows the same polymorphic pattern for `entity_type` / `entity_id`.
- `Notification` belongs to a `User`, with a type, JSON payload and read timestamp. Delivery through the outbox is asynchronous.

### Logical references without foreign keys

Several specified relationships are polymorphic or external and therefore are not drawn as FK edges. They are still explicit in the schema:

| Entity | Logical target | Link fields |
|---|---|---|
| `OrderStatusHistory` | `Order` or `MerchantOrder` | `entity_type`, `entity_id` |
| `StockMovement` | Order, reservation or other stock reference | `ref_type`, `ref_id` |
| `PaymentEvent` | Payment / provider event | `provider`, `provider_event_id`, payload |
| `OutboxEvent` | Any business aggregate, including Order and Payment | `aggregate_type`, `aggregate_id` |
| `AuditLog` | Any audited entity | `entity_type`, `entity_id` |

These are intentionally not foreign-key edges: the specification does not define them as foreign keys, and adding one would misstate the schema. The outbox relay still uses `aggregate_type` and `aggregate_id` to resolve the affected aggregate.

### Integrity invariants requiring database enforcement

Mermaid cardinalities do not express these cross-column rules. They are required invariants; the exact migration syntax must be reviewed before application.

- Merchant-owned child rows require composite ownership keys. The independent `..._id` and `merchant_id` foreign keys do not prove that the two values identify the same merchant-owned parent; the following composite foreign keys are required, and each referenced parent must expose the stated unique key.
  - `ProductVariant(product_id, merchant_id)` → `Product(id, merchant_id)`. Requires `UNIQUE(id, merchant_id)` on `Product`.
  - `ProductImage(product_id, merchant_id)` → `Product(id, merchant_id)`.
  - `ProductImage(file_id, merchant_id)` → `FileAsset(id, merchant_id)`. Requires `UNIQUE(id, merchant_id)` on `FileAsset`.
  - `InventoryItem(variant_id, merchant_id)` → `ProductVariant(id, merchant_id)`. Requires `UNIQUE(id, merchant_id)` on `ProductVariant`.
  - `StockMovement(variant_id, merchant_id)` → `ProductVariant(id, merchant_id)`.
  - `OrderItem(variant_id, merchant_id)` → `ProductVariant(id, merchant_id)`.
- `OrderItem.order_id` must equal the parent `MerchantOrder.order_id`. Enforce with a composite foreign key from `OrderItem(merchant_order_id, order_id)` to `MerchantOrder(id, order_id)`, which requires a unique key on `MerchantOrder(id, order_id)`.
- `OrderItem.merchant_id` must equal the parent `MerchantOrder.merchant_id`. Enforce with a composite foreign key from `OrderItem(merchant_order_id, merchant_id)` to `MerchantOrder(id, merchant_id)`, or combine both checks in one composite key `(merchant_order_id, order_id, merchant_id)` referencing `MerchantOrder(id, order_id, merchant_id)` with a supporting unique constraint. This constraint is required in addition to the new `OrderItem(variant_id, merchant_id)` → `ProductVariant(id, merchant_id)` constraint.
- A `Cart` must have exactly one valid identity: either a customer `user_id` or a guest token. Enforce with `CHECK ((user_id IS NOT NULL) <> (guest_token IS NOT NULL))`; a cart with both or neither is not part of the existing guest/customer cart model.
- A merchant-owned `FileAsset` used as `Merchant.logo_file_id` must have `FileAsset.merchant_id = Merchant.id`. This is a cross-row ownership check; it can be enforced with a composite foreign key/extended unique key or a trigger. The exact mechanism is a migration-design decision, and V1 defines no platform-owned asset exception.

### Constraints and conventions not visible in Mermaid

- All identifiers are UUID v7. Money is `bigint` minor units plus a three-letter currency; V1 uses PKR paisa.
- Every table also has `created_at` and `updated_at` as `timestamptz` per the database conventions. Those columns are omitted from the boxes except where the specification names a timestamp that carries domain meaning.
- Unique rules are:

| Unique rule | Columns |
|---|---|
| User email, case-insensitive | `email` |
| Merchant slug | `slug` |
| Merchant membership | `(merchant_id, user_id)` |
| Merchant order per merchant | `(order_id, merchant_id)` |
| Merchant order composite target | `(id, order_id, merchant_id)` |
| Product ownership target | `(id, merchant_id)` |
| Variant ownership target | `(id, merchant_id)` |
| File ownership target | `(id, merchant_id)` |
| Variant SKU within a merchant | `(merchant_id, sku)` |
| Guest cart token, when present | `guest_token` |
| Cart line per variant | `(cart_id, variant_id)` |
| Order number | `order_number` |
| Payment event deduplication | `(provider, provider_event_id)` |
| Checkout idempotency | `(user_id, scope, key)` |

- Composite unique rules are also shown as comments on the participating columns because Mermaid ER cannot attach a table-level constraint to multiple attributes. The `(id, merchant_id)` keys on `Product`, `ProductVariant` and `FileAsset`, and `(id, order_id, merchant_id)` on `MerchantOrder`, are the required targets for the composite ownership foreign keys above.
- `UNIQUE(order_id, merchant_id)` on `MerchantOrder` is a table-level constraint. The reviewed SQL migration must create it after the table and before checkout relies on the one-merchant-order-per-merchant invariant.
- CHECK constraints, partial indexes and row-level security are database concerns and are described above rather than drawn as entities.
- The 26 represented entities are: `User`, `RefreshToken`, `UserToken`, `Address`, `Merchant`, `MerchantMember`, `Category`, `Product`, `ProductVariant`, `ProductImage`, `FileAsset`, `InventoryItem`, `InventoryReservation`, `StockMovement`, `Cart`, `CartItem`, `Order`, `MerchantOrder`, `OrderItem`, `OrderStatusHistory`, `Payment`, `PaymentEvent`, `IdempotencyKey`, `OutboxEvent`, `Notification` and `AuditLog`.

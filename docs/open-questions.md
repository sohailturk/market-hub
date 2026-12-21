# MarketHub — Open Questions Register

**Stage:** M0 (discovery documents only)
**Purpose:** one index of every `OPEN-*` item recorded in the M0 documents, plus the additional questions added by the cross-document audit consolidation and final M0 corrections. Residual risks are tracked separately in `docs/risks.md`.

## Rules

- An `OPEN-*` item is **not** a decision. It must not be implemented from.
- Resolving an item requires a human decision and, where it changes a contract, an ADR.
- IDs are stable. Do not renumber or reuse an ID; add a new one instead.
- The source document named in this register, or the register table that introduces it for items added by the M0 audit and final corrections, contains the full question and rationale. This register is an index, not a second source of truth.
- Existing items are kept open unless an explicit approved decision resolves them. The F-01 category decision resolves the category-ownership contradiction; it does not close unrelated open items.
- The category archive representation is approved: `Category.archived_at IS NULL` means active and `archived_at IS NOT NULL` means archived. This is a decision, not an open item. `OPEN-CAT-2` covers only deletion of a category referenced by products, child categories or other records.
- `docs/risks.md` is the approved M0 risk register. Neither it nor this register overrides an accepted ADR or an approved product requirement.

## Newly recorded by the M0 audit consolidation

These six items were added because the audit found behaviour or constraints that the existing sources do not settle.

| ID | Question | Why it matters | Related documents |
|---|---|---|---|
| OPEN-PAY-6 | How is payment initiation recovered if the API process dies after the checkout transaction commits but before `PaymentPort` is called? | The committed order and `PENDING` payment exist, but no provider attempt may have happened. No durable payment-initiation mechanism is specified. This is a reliability gap between checkout commit and the external call, which ADR-0006 deliberately does not put in the outbox. | `docs/erd.md` § "Payments, events and asynchronous work"; ADR-0006 Decision 8; ADR-0008 |
| OPEN-PAY-7 | May an `Order` have multiple `Payment` records, especially after `PAYMENT_FAILED` if retry is later approved, and what invariant applies? | The ERD deliberately omits a unique `order_id` constraint. The retry model and whether one order may have more than one payment attempt are not decided. | `docs/erd.md` Order–Payment relationship; `docs/state-machines.md` OPEN-SM-9; ADR-0008 |
| OPEN-RLS-6 | How does a user with multiple `MerchantMember` rows select an active merchant context for a request, and how is that membership validated server-side without treating a caller-supplied `merchant_id` as authorization? | One user may belong to more than one merchant, so the active tenant is not derivable from identity alone. The selection and validation mechanism is unspecified. | ADR-0003; `docs/erd.md` "Merchant tenancy and ownership" |
| OPEN-INV-1 | Is an `InventoryItem` created with its `ProductVariant` or lazily when stock is first recorded? | The ERD permits a variant with no stock record (the `PRODUCT_VARIANT`–`INVENTORY_ITEM` cardinality). Checkout's conditional update treats a missing row as unavailable, so the creation rule changes sellability. | `docs/erd.md` "Inventory and cart"; US-14 |
| OPEN-CAT-1 | What is the uniqueness scope for `Product.slug` and `Category.slug`? | Public routing needs stable uniqueness, but the ERD unique rules name only merchant slug, SKU and other keys. The scope may be global or merchant-scoped by product. | `docs/erd.md` "Catalog and files"; "Constraints and conventions not visible in Mermaid" |
| OPEN-CHECKOUT-1 | When the same `(user_id, scope, key)` idempotency key is reused with a different request body, what response is required? | US-13 defines same-key/same-request replay. A different body with the same key is not specified, and checkout safety needs an explicit rejection rather than a second order. | `docs/erd.md` "Payments, events and asynchronous work"; US-13; ADR-0006 |

None of these questions changes an accepted decision. They record gaps; they do not choose an answer.

## Added by final M0 corrections

| ID | Question | Why it matters | Related documents |
|---|---|---|---|
| OPEN-CAT-2 | If an Admin deletes a category that is referenced by products, child categories or other records, what happens — reject, reassign, cascade, or archive? | US-21 defines deletion for unreferenced categories but does not specify referenced-category behavior. Choosing cascade, reassignment or silent deletion would be an unapproved product/data decision. | `docs/erd.md` "Catalog and files"; US-21 |

## Existing open-question index

### State machines — `docs/state-machines.md` §10

| ID | Topic |
|---|---|
| OPEN-SM-1 | Who may cancel an `Order` in `PENDING_PAYMENT` and `PAID`, and what reason is recorded? |
| OPEN-SM-2 | What condition and actor move `PAID` → `COMPLETED`? |
| OPEN-SM-3 | Which process moves `PENDING_PAYMENT` → `EXPIRED`, and when relative to reservation expiry? |
| OPEN-SM-4 | What is the Order state when a late success can re-reserve stock, given `EXPIRED` → `PAID` is not approved? |
| OPEN-SM-5 | What happens to `MerchantOrder` rows and `HELD` reservations when the parent order fails, expires or is cancelled? |
| OPEN-SM-6 | What is the Order status when one or all merchant orders are cancelled? |
| OPEN-SM-7 | Which history store records `Payment`, `InventoryReservation` and `Product` transitions? |
| OPEN-SM-8 | Does cancelling a `MerchantOrder` restock the variant and write a `CANCELLATION` stock movement? |
| OPEN-SM-9 | May a customer retry payment after `PAYMENT_FAILED`? |
| OPEN-SM-10 | How are system-generated `Order` and `MerchantOrder` transitions represented in `OrderStatusHistory` — nullable actor, actor type, or designated system user? |

### Row-level security and tenancy — ADR-0003

| ID | Topic |
|---|---|
| OPEN-RLS-1 | Exact policy set per merchant-owned table, command coverage, `USING` vs `WITH CHECK`, and tenant-setting name/type. |
| OPEN-RLS-2 | How legitimate cross-tenant paths operate as a non-owner role under `FORCE ROW LEVEL SECURITY`. |
| OPEN-RLS-3 | Whether `InventoryReservation` gets a `merchant_id` column for direct tenant scoping. |
| OPEN-RLS-4 | How a merchant accesses the parent `Order` information needed to fulfil its own `MerchantOrder` without broad order access. |
| OPEN-RLS-5 | What RLS mechanism permits multi-merchant checkout to read and update merchant-owned rows in one transaction. |
| OPEN-RLS-6 | How a user with multiple merchant memberships selects and validates an active merchant context. |

### Worker, queue and outbox

| ID | Topic | Source |
|---|---|---|
| OPEN-WORKER-1 | Worker packaging, entrypoint and module ownership of background work. | ADR-0001 |
| OPEN-WORKER-2 | How module boundaries are enforced. | ADR-0001 |
| OPEN-WORKER-3 | API/worker deploy policy against one schema. | ADR-0001 |
| OPEN-WORKER-4 | Which process owns SSE connection lifecycle and worker-to-API notification handoff. | ADR-0001 |
| OPEN-BULL-1 | Queue names, job names, retry counts, backoff and dead-letter thresholds. | ADR-0005 |
| OPEN-BULL-2 | Redis durability and availability configuration. | ADR-0005 |
| OPEN-BULL-3 | Idempotency key and "already applied" record per job type. | ADR-0005 |
| OPEN-BULL-4 | Whether reservation expiry is one global job or one per merchant, and how it reads across tenants. | ADR-0005 |
| OPEN-BULL-5 | Whether reservation expiry is a database-backed polling loop or a BullMQ repeatable job with database-backed recovery; how a lost schedule is recreated. | ADR-0005 |
| OPEN-OUTBOX-1 | Retention and cleanup of published and dead-lettered outbox rows. | ADR-0006 |
| OPEN-OUTBOX-2 | Payload versioning and consumer tolerance for older shapes. | ADR-0006 |
| OPEN-OUTBOX-3 | Whether `OutboxEvent` needs explicit failure state beyond BullMQ. | ADR-0006 |
| OPEN-OUTBOX-4 | Whether per-aggregate ordering is required. | ADR-0006 |

### Payments, storage, search and edge

| ID | Topic | Source |
|---|---|---|
| OPEN-PAY-1 | Fake provider contract: endpoints, event names, identifiers, signature, timestamps, retries, ordering. | ADR-0008 |
| OPEN-PAY-2 | Who processes `REFUND_REQUIRED` in V1 and what record exists. | ADR-0008 |
| OPEN-PAY-3 | Whether webhook amount/currency is verified against the stored payment. | ADR-0008 |
| OPEN-PAY-4 | When `provider_payment_id` is assigned and how `Payment.idempotency_key` relates to `IdempotencyKey.key`. | ADR-0008 |
| OPEN-PAY-5 | Webhook rate limiting and malformed/oversized payload handling. | ADR-0008 |
| OPEN-PAY-6 | Recovery of payment initiation after a post-commit API crash. | ADR-0008; ADR-0006 |
| OPEN-PAY-7 | Whether an order may have multiple payments, especially after `PAYMENT_FAILED` and retry. | ADR-0008; ERD |
| OPEN-STORAGE-1 | Bucket policy, object-key layout and privacy of `PENDING`/`REJECTED` objects. | ADR-0007 |
| OPEN-STORAGE-2 | Cleanup of abandoned, rejected and replaced objects. | ADR-0007 |
| OPEN-STORAGE-3 | Presigned POST size, content-type and key constraints; maximum upload size. | ADR-0007 |
| OPEN-STORAGE-4 | Image variants: sizes, formats, quality, addressing and serving. | ADR-0007 |
| OPEN-STORAGE-5 | Whether `REJECTED` assets are ever re-validated or deleted. | ADR-0007 |
| OPEN-SEARCH-1 | Whether PostgreSQL and Elasticsearch must return comparable relevance. | ADR-0009 |
| OPEN-SEARCH-2 | Cursor portability and stable tie-breakers across backends. | ADR-0009 |
| OPEN-SEARCH-3 | Exact fallback triggers, timeout and retry policy. | ADR-0009 |
| OPEN-SEARCH-4 | Searchable fields; whether facets and autocomplete are part of the shared port contract. | ADR-0009 |
| OPEN-SEARCH-5 | PostgreSQL full-text index definition and how `Product.search_version` drives reindexing. | ADR-0009 |
| OPEN-NGINX-1 | TLS termination and trusted forwarded headers/request id. | ADR-0010 |
| OPEN-NGINX-2 | Proxy configuration for Server-Sent Events. | ADR-0010 |
| OPEN-NGINX-3 | Nginx cache rules for authenticated/personalised content in M11. | ADR-0010 |
| OPEN-NGINX-4 | Preventing direct access to the API port. | ADR-0010 |
| OPEN-NGINX-5 | Proxy timeouts and body/header size limits. | ADR-0010 |

### Identity, database and catalogue

`OPEN-AUTH-1` to `OPEN-AUTH-5` were resolved by the human project owner on 2026-12-16. The resolutions are recorded in ADR-0004 and the status column below cites the decision. `OPEN-AUTH-2` is only partially resolved: the client coordination rule and the 5-second grace window are approved, but the precise server-side grace/replay mechanism remains open.

| ID | Topic | Source | Status |
|---|---|---|---|---|
| OPEN-AUTH-1 | Access/refresh token lifetimes and absolute session lifetime. | ADR-0004 | RESOLVED 2026-12-16 — ADR-0004 Decisions 1, 2 and 10: access 10 minutes, refresh 7 days, absolute session 30 days that refresh cannot extend. |
| OPEN-AUTH-2 | Concurrent refresh handling without false reuse detection. | ADR-0004 | PARTIALLY RESOLVED 2026-12-16 — ADR-0004 Decision 4: client single-flight coordination and a 5-second grace window approved. The precise server-side grace-window and replay-handling mechanism remains OPEN and blocks refresh-rotation implementation. |
| OPEN-AUTH-3 | Hash function and salting for refresh and single-use tokens. | ADR-0004 | RESOLVED 2026-12-16 — ADR-0004 Decisions 2 and 8: unsalted SHA-256, at least 256 bits of CSPRNG entropy, raw tokens never stored. |
| OPEN-AUTH-4 | Logout revocation semantics. | ADR-0004 | RESOLVED 2026-12-16 — ADR-0004 Decision 11: revoke the presented token family only; other sessions and families are unaffected. |
| OPEN-AUTH-5 | Access-JWT claims and whether `platform_role` is included. | ADR-0004 | RESOLVED 2026-12-16 — ADR-0004 Decision 12: `sub` and `platform_role` (CUSTOMER or ADMIN) only; merchant permissions and authorization are resolved server-side, never from claims. |
| OPEN-DB-1 | Verified Prisma 7 CLI syntax for `migrate dev --create-only`. | ADR-0002 | Open. |
| OPEN-DB-2 | Verified PostgreSQL 18 `uuidv7()` support and server version. | ADR-0002 | Open. |
| OPEN-DB-3 | Migration runner and owner-role credential handling in deployment. | ADR-0002 | Open. |
| OPEN-DB-4 | CI check that Prisma schema and applied SQL agree. | ADR-0002 | Open. |
| OPEN-CAT-1 | Uniqueness scope for `Product.slug` and `Category.slug`. | ERD | Open. |
| OPEN-CAT-2 | Deletion behavior for a category referenced by products, child categories or other records. | ERD; US-21 | Open. |
| OPEN-INV-1 | Whether `InventoryItem` is created with the variant or lazily. | ERD | Open. |
| OPEN-CHECKOUT-1 | Idempotency-Key reuse with a different request body. | ERD; US-13 | Open. |

## M0 closure impact

- The category-ownership contradiction (audit F-01) is resolved by the approved decision that categories are platform-wide and Admin-managed. The PRD, US-05, ERD, ADR-0003, `AGENTS.md` and the mentor prompt now agree.
- The remaining `OPEN-*` items are recorded questions, not contradictions to hide. They do not prevent M0 from closing as a documentation set, but they do block the implementation slices they name.
- In particular, OPEN-SM-4 still blocks the re-reservation-success branch of late payment handling. No `EXPIRED` → `PAID` transition may be implemented until a human decision and, where required, an ADR resolve it.
- OPEN-RLS-4, OPEN-RLS-5 and OPEN-RLS-6 must be decided before the merchant-fulfilment and checkout/RLS work they govern.
- OPEN-CAT-2 records the category deletion behavior that US-21 deliberately leaves undecided when products, child categories or other records reference the category. The nullable `archived_at` archive representation itself is approved and is not open. Residual risks and their existing controls are recorded in `docs/risks.md`.

# MarketHub — Product Requirements Document

**Scope:** Version 1 (V1). **Source of truth:** `markethub-mentor-prompt.md`. **Stage:** M0 (discovery documents only).

## 1. Problem

- Independent shops must each build and run their own storefront, checkout and payment handling to sell online.
- A customer buying from several shops has to complete a separate purchase and payment for every shop.
- Shops need a trustworthy shared record of stock and orders so the same unit is never sold twice.
- The platform needs a reliable, auditable way to earn commission on the sales it enables.

## 2. Users and Roles

- **Guest:** browses the storefront and can hold a cart that merges into their account on login.
- **Customer:** registered buyer who manages addresses, checks out across shops and tracks their orders.
- **Merchant Owner:** manages a shop, its products and stock, assigns existing active categories to its products within its product permissions, and fulfils that shop's part of each order.
- **Merchant Staff:** handles fulfilment of its shop's merchant orders only. It may view the order-item snapshots and the limited product information needed to fulfil those merchant orders, but has no general catalogue browsing or product-management permission; it cannot edit products or manage the shop, and carries the `STAFF` member role.
- **Admin:** reviews merchant applications (approve, reject, suspend); is the only role that can create, edit, archive or delete platform-wide categories, including deletion of unreferenced categories (US-21); and administers the platform.

## 3. Product Scope (V1)

- One website where many independent shops sell, in one country, with an English UI and prices in PKR stored as integer paisa.
- A customer buys from several shops in one cart and pays once; each shop sees and fulfils only its own merchant orders.
- The platform earns a commission per merchant order, based on the merchant's commission basis points.
- Payments run through a fake provider behind `PaymentPort`; a real provider is a later adapter swap.
- No returns, disputes, promotions or mobile app in V1.

## 4. Functional Requirements

- **Identity and access:** registration and login with Argon2id, cookie-based sessions with rotating refresh tokens and reuse detection, email verification, password reset and rate limiting.
- **Catalog and storefront:** Admin-only management of platform-wide categories (US-21); merchant CRUD for products, variants and images using existing active categories; file uploads with magic-byte validation; public browsing with cursor pagination and search (PostgreSQL full-text, Elasticsearch behind `SearchPort`).
- **Inventory and cart:** stock adjustments with an append-only movement log, availability checks, guest and user carts, cart merge on login and price-changed notices.
- **Checkout and orders:** `Idempotency-Key` checkout across merchants in one transaction, 15-minute stock reservations, immutable order item snapshots and customer order history.
- **Payments, fulfilment and admin:** fake-provider webhooks processed at most once, order state machines with history, merchant fulfilment with tracking, notifications, admin merchant review and audit log.

## 5. Non-Functional Requirements

- The server is the source of truth for prices, stock and totals; client-supplied values are never trusted.
- A committed order is never lost and the same unit is never sold twice, including under concurrent buyers and double submits.
- Merchant isolation is enforced in application authorization and in PostgreSQL row-level security (`FORCE`, non-owner app role, transaction-local tenant context).
- The runtime is a modular monolith of two processes (API and worker); modules interact only through exported services and external providers sit behind ports.
- The system is operable and testable: structured logs with request IDs, OpenAPI, RFC 9457 errors, cursor pagination, metrics and traces.

## 6. Business Rules

- Available stock is `on_hand - reserved` and is never negative; a variant is sellable only if its product is `ACTIVE`, the variant is active and the merchant is `APPROVED`.
- `Category` is platform-wide and has no `merchant_id`. `archived_at IS NULL` means the category is active; `archived_at IS NOT NULL` means it is archived. Only Admins can create, edit, archive or delete categories; merchant users with product-edit permission may assign existing active categories to their products. An archived category cannot be selected for a new product or a new category assignment, while existing product-category relationships are retained and archiving must never delete or detach them. Category archiving is a catalogue flag, not a seventh state machine. Deletion of a category referenced by products, child categories or other records remains OPEN-CAT-2.
- A reservation holds stock for 15 minutes and only moves `HELD` → `COMMITTED`, `RELEASED` or `EXPIRED`; the six documented state machines in `docs/state-machines.md` are the currently approved machines, and each approved transition records actor, reason, previous state, next state and timestamp. `FileAsset`'s `PENDING` → `VALIDATED`/`REJECTED` lifecycle is documented in US-06 and ADR-0007, not as a seventh state machine.
- Totals are recomputed on the server; order items are immutable snapshots; commission is `commission_bps` of the merchant order subtotal, stored at order time.
- Checkout claims the idempotency key, locks variants in a fixed order and reserves stock conditionally in one transaction; the payment provider is called only after commit.
- Every payment webhook is processed at most once, and a guest cart merges into the user's cart on login with quantities capped at stock.

## 7. Out of Scope

- Returns and disputes.
- Promotions and discount campaigns.
- Multiple countries, currencies or languages, and a mobile app.
- A real payment provider integration; V1 uses only the fake provider contract.

## 8. Success Criteria

- Two customers competing for one unit produce exactly one successful order and reservation.
- A double-submitted checkout produces exactly one order and one payment for the same idempotency key.
- A replayed payment webhook produces no duplicate payment effect.
- Merchant A cannot read or modify Merchant B's data, even with application-code bugs.
- An order keeps its original price after a product price change, search still works with Elasticsearch stopped, and work committed while the worker is stopped resumes after restart without duplicate business effects.

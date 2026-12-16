# MarketHub — User Stories and Acceptance Criteria

**Document stage:** M0 (discovery documents only)
**Sources:** `docs/prd.md` and `markethub-mentor-prompt.md` (located at the repository root)
**Roles:** Guest, Customer, Merchant Owner, Merchant Staff, Admin
**Areas:** The five feature areas in PRD section 4 — identity and access; catalog and storefront; inventory and cart; checkout and orders; payments, fulfilment and admin.

All stories are behaviour-level. Money is PKR stored as integer paisa. V1 exclusions from the PRD (returns, disputes, promotions, multiple countries, currencies or languages, a mobile app, and a real payment provider) do not appear below.

| Area | Stories |
|---|---|
| Identity and access | US-01 to US-04 |
| Catalog and storefront | US-05 to US-08 |
| Inventory and cart | US-09 to US-12 |
| Checkout and orders | US-13 to US-16 |
| Payments, fulfilment and admin | US-17 to US-21 |

## Identity and Access

### US-01: Register and verify an email address

**Role:** Guest

As a Guest,
I want to create an account and verify my email address,
So that I can become a registered Customer and buy from shops.

**Acceptance Criteria**
- Given an email address that is not registered, when the Guest registers with a full name, email address and password, then an account is created with platform role `CUSTOMER` and no email verification timestamp.
- Given a completed registration, when the stored account is inspected, then only an Argon2id password hash is stored and the plaintext password is never persisted.
- Given an unverified account, when a verification email is requested, then a single-use `VERIFY_EMAIL` token is stored only as a hash with an expiry, and the email is sent through the mail port.
- Given a valid, unexpired and unused verification token, when it is used, then the account's email verification timestamp is set and the token is marked used.
- Given a verification token that has expired or was already used, when it is used, then verification is rejected and the account remains unverified.

### US-02: Log in with a secure cookie session

**Role:** Customer

As a Customer,
I want to log in with my email address and password and receive a secure cookie session,
So that I can access my account without exposing tokens to browser scripts.

**Acceptance Criteria**
- Given a registered Customer, when valid credentials are submitted, then a short-lived access token and an opaque refresh token are set as httpOnly, SameSite=Lax cookies, with Secure enabled in production.
- Given a successful login, when the refresh token is persisted, then only its hash is stored.
- Given invalid credentials, when login is attempted, then the request is rejected with RFC 9457 problem details including a request ID, and no session cookies are set.
- Given repeated failed login attempts beyond the configured limit, when further attempts are made, then rate limiting rejects them.
- Given a login request whose Origin does not match the approved origin, when it is submitted, then it is rejected before a session is created.

### US-03: Rotate refresh tokens and detect reuse

**Role:** Customer

As a Customer,
I want my session refresh to rotate tokens and detect reuse,
So that a stolen refresh token cannot keep access alive.

**Acceptance Criteria**
- Given a valid refresh token, when the session is refreshed, then a new refresh token is issued, the presented token is marked rotated, and only token hashes are stored.
- Given a refresh token that has already been rotated, when it is presented again, then reuse is detected and the entire token family is revoked.
- Given a revoked or expired refresh token, when it is presented, then refresh is rejected and no new session is issued.
- Given a token family revoked by reuse detection, when any token from that family is presented, then refresh is rejected.

### US-04: Reset a forgotten password

**Role:** Customer

As a Customer,
I want to reset my password through a single-use email token,
So that I can regain access to my account securely.

**Acceptance Criteria**
- Given a registered Customer, when a password reset is requested, then a single-use `RESET_PASSWORD` token is stored only as a hash with an expiry, and the reset email is sent through the mail port.
- Given a valid, unused reset token, when a new password is submitted, then the password is replaced with an Argon2id hash and the token is marked used.
- Given an expired or already used reset token, when it is submitted, then the reset is rejected and the existing password is unchanged.
- Given repeated reset requests beyond the configured limit, when further requests are made, then rate limiting rejects them.
- Given a completed password reset, when the same token is presented again, then it is rejected as already used.

## Catalog and Storefront

### US-05: Manage products and variants using platform-wide categories

**Role:** Merchant Owner

As a Merchant Owner,
I want to create and maintain my shop's products and variants using existing active platform-wide categories,
So that customers see an accurate catalogue.

> Category management is Admin-only (PRD §2, US-21). This story covers merchant product and variant management using existing active categories; it does not grant category management.

**Acceptance Criteria**
- Given a Merchant Owner or Merchant Staff member, when they attempt to create, edit, archive or delete a category, then the action is denied; categories are platform-wide and Admin-managed.
- Given an `APPROVED` Merchant Owner, when a product is created, then it is stored with status `DRAFT`, the owner's `merchant_id` and an existing active platform-wide category (`archived_at IS NULL`).
- Given a Merchant Owner creating or editing a product, when categories are offered for assignment, then only active categories are selectable; an archived category cannot be assigned.
- Given an existing product whose category is archived, when the product is read or edited, then its current category relationship is retained and is not deleted or detached by the archive.
- Given a product in `DRAFT`, when the owner activates it, then its status becomes `ACTIVE`; `ACTIVE` and `ARCHIVED` may switch both ways.
- Given a variant, when it is saved, then its SKU is unique within the merchant, its price is stored as an integer minor-unit amount with a three-letter currency, and the same SKU may exist for a different merchant.
- Given invalid product or variant input, when it is submitted, then the request is rejected with RFC 9457 problem details and no partial record is persisted.
- Given a variant, when sellability is evaluated, then it is sellable only if its product is `ACTIVE`, the variant is active and its merchant is `APPROVED`.

### US-06: Upload product images with content validation

**Role:** Merchant Owner

As a Merchant Owner,
I want to upload product images that are validated by their content,
So that unsafe or disguised files never reach the storefront.

**Acceptance Criteria**
- Given a Merchant Owner uploading a product image, when the upload is initiated, then the owner receives a presigned POST for the S3-compatible file store and a `FileAsset` is recorded as `PENDING` with the owner's `merchant_id`.
- Given a file whose magic bytes identify an image, when the worker validates it, then the `FileAsset` becomes `VALIDATED` and image variants are generated with sharp.
- Given a file renamed to an image extension whose magic bytes do not identify an image, when the worker validates it, then the `FileAsset` becomes `REJECTED` and it cannot be attached to a product.
- Given a `VALIDATED` image belonging to the owner's merchant, when it is attached to a product, then a `ProductImage` is stored with product, merchant, file, position and alt text.
- Given a file owned by another merchant, when a Merchant Owner attempts to attach it as a product image or use it as the shop logo, then the action is denied; V1 defines no platform-owned asset exception.

### US-07: Browse the public catalogue with cursor pagination

**Role:** Guest

As a Guest,
I want to browse products page by page,
So that I can discover what shops sell without an account.

**Acceptance Criteria**
- Given a public catalogue with more products than fit on one page, when a Guest requests the first page, then the response contains `items` and a `nextCursor`.
- Given a returned `nextCursor`, when the Guest requests the next page with it, then the next set of items is returned without repeating items from the previous page.
- Given the final page, when it is requested, then the returned items are complete and no further cursor is offered.
- Given an `ACTIVE` product from an `APPROVED` merchant, when a Guest opens its detail, then its active variants and PKR prices in integer minor units are shown.
- Given a product that is not `ACTIVE`, when a Guest attempts to add one of its variants to a cart, then the variant is not sellable and cannot be added.

### US-08: Search the catalogue with PostgreSQL fallback

**Role:** Guest

As a Guest,
I want to search product text,
So that I can find products across shops even when the search service is unavailable.

**Acceptance Criteria**
- Given product data available to search, when a Guest submits a search term, then matching products are returned using cursor pagination with `items` and `nextCursor`.
- Given Elasticsearch is stopped, when the same search is executed, then results are still returned from PostgreSQL full-text search.
- Given search is configured to use Elasticsearch, when a search runs, then the call goes through `SearchPort` so the backend can be swapped without changing callers.
- Given a search term with no matches, when it is submitted, then an empty `items` collection is returned and no further cursor is offered.
- Given results containing products from several shops, when they are returned, then every item remains scoped to its own merchant.

## Inventory and Cart

### US-09: Adjust stock with an append-only movement log

**Role:** Merchant Owner

As a Merchant Owner,
I want to record stock changes with a reason,
So that available stock is trustworthy and every change is explainable.

**Acceptance Criteria**
- Given a variant with `on_hand` and `reserved`, when available stock is calculated, then it equals `on_hand - reserved` and is never negative.
- Given a Merchant Owner receiving stock, when the adjustment is submitted, then `on_hand` increases by the stated delta and an append-only `StockMovement` with reason `RECEIVE`, actor and reference is written.
- Given a manual correction, when it is submitted, then an append-only `StockMovement` with reason `ADJUSTMENT` is written.
- Given a reduction that would make `on_hand` less than `reserved`, when it is submitted, then the database CHECK constraint rejects it and no stock movement is written.
- Given a stock movement has been recorded, when an update or delete is attempted, then it is refused because movements are append-only.
- Given concurrent stock changes, when they complete, then no sequence leaves available stock negative.

### US-10: Build a guest cart

**Role:** Guest

As a Guest,
I want to add items to a cart before registering,
So that I can shop immediately and keep my selections.

**Acceptance Criteria**
- Given a Guest with no account, when an available variant is added, then a cart is created with a null `user_id` and a unique guest token, and the `CartItem` stores the variant, quantity and price when added.
- Given the same variant is already in the Guest cart, when it is added again, then the existing `CartItem` quantity changes instead of a duplicate line being created.
- Given the requested quantity would exceed `on_hand - reserved`, when the Guest adds it, then the cart does not hold more than the available quantity.
- Given a variant whose product is not `ACTIVE`, the variant is inactive or the merchant is not `APPROVED`, when the Guest adds it, then it cannot be added.

### US-11: Merge a guest cart on login

**Role:** Customer

As a Customer who shopped as a Guest,
I want my guest cart merged into my account cart when I log in,
So that I do not lose my selections.

**Acceptance Criteria**
- Given a Guest cart with items and a Customer cart, when the Guest logs in, then the guest items are merged into the Customer's cart.
- Given the same variant exists in both carts, when the merge occurs, then the quantities are combined into one `CartItem` and capped at `on_hand - reserved`.
- Given a Guest cart with several variants, when the Guest logs in, then every guest item is represented in the Customer's cart subject to availability.
- Given the merge completes, when the Customer continues shopping, then the Customer's cart contains the merged items.

### US-12: See price-changed notices before checkout

**Role:** Customer

As a Customer,
I want to be told when a cart item's price has changed,
So that I know the current price before paying.

**Acceptance Criteria**
- Given a `CartItem` stored with its price when added, when the variant's current price differs, then a price-changed notice is shown for that item.
- Given the price is unchanged, when the Customer views the cart, then no price-changed notice is shown for that item.
- Given a price-changed item, when checkout is submitted, then the server recomputes the total from current authoritative variant prices and never from client-supplied values or the price when added.
- Given the checkout completes, when the order is viewed, then the immutable order item snapshot shows the price charged at order time.

## Checkout and Orders

### US-13: Check out across shops with one idempotent request

**Role:** Customer

As a Customer,
I want to check out a multi-shop cart once and pay once,
So that I can buy from several shops in a single purchase.

**Acceptance Criteria**
- Given a cart with items from more than one `APPROVED` merchant and a valid `Idempotency-Key`, when checkout is submitted, then one transaction creates one order, one merchant order per merchant, immutable order item snapshots, `HELD` reservations, one `PENDING` payment and an outbox event, and clears the cart.
- Given checkout is submitted without an `Idempotency-Key`, when it is processed, then it is rejected with RFC 9457 problem details and no order is created.
- Given the same `Idempotency-Key` and the same request are submitted again, when it is processed, then no second order or payment is created and the stored response for that key is returned.
- Given client-supplied totals, subtotals, commission or prices, when checkout is processed, then the server ignores them, recomputes totals from authoritative records and stores commission as `commission_bps` of each merchant order subtotal.
- Given an item is unavailable during the transaction, when the conditional reservation update affects zero rows, then the whole transaction rolls back and no order, payment or partial reservation remains.
- Given the checkout transaction has not committed, when the payment provider would be called, then the call occurs only after commit.

### US-14: Prevent overselling under concurrent buyers

**Role:** Customer

As a Customer,
I want the unit I buy to be exclusively reserved,
So that two people cannot pay for the same item.

**Acceptance Criteria**
- Given exactly one unit is available for a variant, when two Customers submit checkout concurrently, then exactly one order and one `HELD` reservation are created and the other checkout fails for insufficient stock.
- Given the losing checkout, when it fails, then its transaction rolls back with no order, payment or reservation.
- Given a checkout is in progress, when a competing checkout evaluates the same variant, then stock is reserved with a conditional update on `on_hand - reserved` rather than a decrement based on a prior read.
- Given a double-submitted checkout with the same `Idempotency-Key`, when both requests arrive, then exactly one order and one payment exist for that key.
- Given multiple variants in one checkout, when rows are locked, then they are locked in a fixed deterministic order.

### US-15: Hold stock for 15 minutes and expire it safely

**Role:** Customer

As a Customer,
I want my stock held for 15 minutes while I pay,
So that my order is protected without blocking stock forever.

**Acceptance Criteria**
- Given a committed checkout, when reservations are created, then each is `HELD` with an expiry 15 minutes after creation.
- Given a `HELD` reservation before expiry, when payment succeeds, then the reservation becomes `COMMITTED` and cannot later move to another state.
- Given a `HELD` reservation whose expiry has passed, when the expiry worker runs, then the reservation becomes `EXPIRED` and its reserved quantity is released.
- Given a reservation in `COMMITTED`, `RELEASED` or `EXPIRED`, when any further transition is attempted, then it is rejected.
- Given the worker was stopped while reservations expired, when it restarts, then it processes the expired reservations without duplicate business effects.
- Given a verified success event that arrives while the `Payment` record is still `PENDING` and the order's reservation has expired, when stock cannot be re-reserved, then the payment becomes `REFUND_REQUIRED`.

### US-16: Keep immutable order snapshots and history

**Role:** Customer

As a Customer,
I want my order to preserve what I bought and at what price,
So that later catalogue changes cannot alter my purchase record.

**Acceptance Criteria**
- Given a placed order, when a merchant later changes a product title, SKU, options or price, then the order item snapshot values remain unchanged.
- Given an order item snapshot, when it is stored, then it contains the product title, SKU, options, unit price, quantity, line total, merchant and variant references, with money stored as integer minor units plus currency.
- Given a legal order or merchant-order transition, when it occurs, then an `OrderStatusHistory` row records entity type, entity ID, previous status, next status, actor, reason and timestamp.
- Given an illegal transition, when it is attempted, then it is rejected and no history row is written.
- Given a Customer's order history, when it is requested, then only that Customer's orders are returned.
- Given another Customer's order, when the first Customer requests it, then access is denied.

## Payments, Fulfilment and Admin

### US-17: Process each payment webhook at most once

**Role:** Customer

As a Customer,
I want my payment webhook processed at most once,
So that retries or replays cannot charge or fulfil me twice.

**Acceptance Criteria**
- Given a webhook with a valid HMAC signature and an acceptable timestamp, when it is received, then a `PaymentEvent` is stored with the provider and provider event ID.
- Given a webhook whose signature is invalid or whose timestamp is outside the accepted window, when it is received, then it is rejected before any payment state changes.
- Given a `PaymentEvent` whose provider plus provider event ID already exists, when a duplicate webhook arrives, then the unique constraint rejects the duplicate, no second payment effect occurs and the provider receives a 200 response.
- Given a valid success event, when it is processed, then one transaction locks the payment, ignores final states, marks the payment `SUCCEEDED` and the order `PAID`, commits reservations with `SALE` stock movements and writes an outbox event.
- Given a valid failure event, when it is processed, then one transaction marks the payment `FAILED`, transitions the order to `PAYMENT_FAILED`, records the order transition in `OrderStatusHistory`, and releases the applicable `HELD` reservations.
- Given a browser that reports payment success without a verified webhook, when the order is inspected, then the order is not marked `PAID`.
- Given a payment already in `SUCCEEDED`, `FAILED` or `REFUND_REQUIRED`, when a later event arrives, then its final state is not changed.
- Given a verified success event that arrives while the `Payment` record is still `PENDING` and the order's reservation has expired, when stock cannot be re-reserved, then the payment becomes `REFUND_REQUIRED`; `SUCCEEDED`, `FAILED` and `REFUND_REQUIRED` remain final.

### US-18: Fulfil the shop's merchant orders

**Role:** Merchant Staff

As a Merchant Staff member,
I want to process my shop's merchant orders and record tracking,
So that customers receive their items and other shops' data stays private.

**Acceptance Criteria**
- Given a paid order containing items from a Merchant Staff member's merchant, when they open fulfilment, then only that merchant's merchant order is visible.
- Given a Merchant Staff member fulfilling its merchant order, when they open the parent order information needed for fulfilment, then they can access only the information necessary for that merchant order and no other merchant's items or order data; the projection/RLS mechanism is OPEN-RLS-4.
- Given a Merchant Staff member, when they access fulfilment, then they may view the order-item snapshots and the limited product information needed to pick and pack their own merchant order, but not general catalogue browsing or product-management screens.
- Given a Merchant Staff member, when they attempt general catalogue browsing or product management, then access is denied; this does not grant broad `Product` or `Order` access, and the fulfilment projection remains OPEN-RLS-4.
- Given a merchant order in `PENDING`, when the staff member accepts it, then it becomes `ACCEPTED` and history records the actor, reason, previous state, next state and timestamp.
- Given a merchant order, when the staff member progresses it, then only `PENDING → ACCEPTED → PACKED → SHIPPED → DELIVERED` and `PENDING` or `ACCEPTED → CANCELLED` are allowed.
- Given a merchant order in `PACKED`, when the staff member attempts to mark it `DELIVERED` directly, then the transition is rejected and no history row is written.
- Given a merchant order being shipped, when the staff member records a carrier and tracking number, then it becomes `SHIPPED` and the shipped timestamp is set.
- Given a merchant order in `SHIPPED`, when the staff member marks it delivered, then it becomes `DELIVERED` and the delivered timestamp is set.
- Given a Merchant Staff member, when they attempt to edit products or manage the shop, then the action is denied.
- Given another merchant's merchant order, when a staff member attempts to read or modify it, then access is denied by application authorization and row-level security.

### US-19: Review merchant applications

**Role:** Admin

As an Admin,
I want to approve, reject or suspend merchants,
So that only legitimate shops sell and every decision is auditable.

**Acceptance Criteria**
- Given a merchant in `PENDING`, when an Admin approves it, then its status becomes `APPROVED` and the reviewer and review timestamp are recorded.
- Given a merchant in `PENDING`, when an Admin rejects it, then its status becomes `REJECTED`, a rejection reason is stored and the reviewer and review timestamp are recorded.
- Given an `APPROVED` merchant, when an Admin suspends it, then it becomes `SUSPENDED`; given a `SUSPENDED` merchant, when an Admin reinstates it, then it becomes `APPROVED`.
- Given a merchant in `PENDING`, when an Admin attempts to suspend it, or given a `REJECTED` merchant, when an Admin attempts to approve it, then the illegal transition is rejected.
- Given any review decision, when it is saved, then an append-only audit log entry records actor, action, entity type, entity ID, before, after, IP and request ID.
- Given a `SUSPENDED` merchant, when its variants are evaluated for sale, then they are not sellable because the merchant is not `APPROVED`.
- Given a non-Admin user, when they attempt a merchant review action, then it is denied.

### US-20: Receive real-time new-order notifications

**Role:** Merchant Staff

As a Merchant Staff member,
I want a real-time notification when a new order includes my shop's items,
So that I can respond to the order promptly.

**Acceptance Criteria**
- Given a new order containing a merchant's items, when the notification is processed, then the merchant's staff receive a real-time notification through Server-Sent Events.
- Given an open Server-Sent Events connection, when the notification is produced, then it is delivered without the staff member refreshing the page.
- Given a staff member belongs to a different merchant, when the order is created, then they do not receive that notification.
- Given a notification is created, when it is stored, then it belongs to the recipient user and records its type, payload and read state.
- Given the worker is stopped when the order is committed, when it restarts, then the committed outbox event is processed without duplicate business effects.

### US-21: Manage platform-wide categories

**Role:** Admin

As an Admin,
I want to create, edit, archive and delete platform-wide categories,
So that merchants can classify products in a shared taxonomy without owning or changing it.

**Acceptance Criteria**
- Given an Admin, when a category is created with a name, slug, optional parent category and position, then it is stored platform-wide with no `merchant_id`, `archived_at` is `NULL`, and the category is active.
- Given an existing category, when an Admin edits its name, slug, optional parent category or position, then the change is persisted; the uniqueness scope for `Category.slug` remains OPEN-CAT-1.
- Given an existing category, when an Admin archives it, then `archived_at` is set to a non-null timestamp and the category is archived; it cannot be selected for new products or new category assignments.
- Given an archived category, when existing products reference it, then their product-category relationships are retained and archiving does not delete the category or detach those relationships.
- Given a merchant user with product-edit permission, when they create or edit a product, then only categories with `archived_at IS NULL` are available for assignment; an archived category cannot be assigned.
- Given a category with no products, child categories or other records referring to it, when an Admin deletes it, then it is deleted.
- Given a category referenced by products, child categories or other records, when an Admin attempts to delete it, then the deletion behavior is OPEN-CAT-2 and must not be implemented by cascade, reassignment or silent deletion until decided.
- Given a Merchant Owner or Merchant Staff member, when they attempt to create, edit, archive or delete a category, then the action is denied; categories are platform-wide and Admin-managed.
- Given a non-Admin user, when they attempt to create, edit, archive or delete a category, then the action is denied and no category is changed.

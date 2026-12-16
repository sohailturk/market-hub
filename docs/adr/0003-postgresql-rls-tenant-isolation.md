# ADR-0003: PostgreSQL row-level security and tenant isolation

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Principles", "Database conventions") and `docs/prd.md` §5. Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Principles", § "Database conventions"; `docs/prd.md` § 5, § 6, § 8; `docs/erd.md` § "Merchant tenancy and ownership"; `docs/user-stories.md` US-06, US-16, US-18, US-19; `AGENTS.md` § 8.
**Related open questions:** OPEN-SM-1 (who may cancel an order), OPEN-SM-5 (merchant orders and held reservations when the parent order fails, expires or is cancelled).

## Context

`Merchant` is the tenant root. `merchant_id` appears on every merchant-owned table: `Product`, `ProductVariant`, `ProductImage`, `FileAsset`, `InventoryItem`, `StockMovement`, `MerchantOrder`, `OrderItem` and `MerchantMember` (ERD). A merchant must see and act on only its own products, files, stock and merchant orders (US-18), and the platform must hold the line "even if application code has a bug" (mentor prompt § Principles; PRD §5).

Two different threats exist and application checks address only one of them:

- an authorization bug that forgets a `merchant_id` filter on a query;
- a code path that intentionally queries without tenant scope, such as a job or an admin screen, and is later reused by tenant-facing code.

The sources require both layers, explicitly: "Merchant isolation is enforced in application authorization and in PostgreSQL row-level security (`FORCE`, non-owner app role, transaction-local tenant context)" (PRD §5), and "Application authorization checks and PostgreSQL RLS are both required; neither replaces the other" (`AGENTS.md` §8). Success criterion 4 is that Merchant A cannot read or modify Merchant B's data even with application-code bugs (PRD §8).

## Decision

1. Application authorization **and** PostgreSQL row-level security are both required. Neither is treated as a substitute for the other.
2. Every RLS-protected table has row-level security enabled **and** `FORCE ROW LEVEL SECURITY`, so the table owner is not silently exempt.
3. The application connects as a **non-owner** role. Migrations and administrative DDL use a separate owner role (`AGENTS.md` §7). Least-privilege grants apply.
4. For tenant-scoped operations, tenant context is set inside the transaction using parameterized SQL equivalent to set_config(name, value, true). Context is transaction-local so it cannot leak through a pooled connection. Operations without a single tenant context must use an explicitly decided access mechanism; see OPEN-RLS-2. Multi-merchant checkout is one such operation and is tracked by OPEN-RLS-5.
5. The tenant identity is derived from the authenticated user's server-side membership (`MerchantMember`), never from a `merchant_id` supplied by the browser or API caller.
6. Every merchant-owned table carries `merchant_id`, and queries touching merchant-owned data are reviewed for tenant scope.
7. Negative tests are required: Merchant A must fail to read or modify Merchant B's rows, exercised through the actual non-owner application role, not a superuser or the owner (`AGENTS.md` §8, §13; US-18).
8. RLS is never disabled to make development or tests easier. `Category` is platform-wide, Admin-managed and intentionally has no `merchant_id`; Merchant Owners, and any merchant user with product-edit permission, may select existing active categories (`archived_at IS NULL`) for their products; Merchant Staff cannot edit products or assign categories. Only Admins may create, edit, archive or delete platform-wide categories. `InventoryReservation` has no `merchant_id` in the specification and is scoped through its `variant_id` and `order_id` (ERD).

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Application-level filtering only.** Rejected by the explicit requirement that isolation survives application bugs, and by the success criterion that names it as a proof.
- **RLS with the owner connection and no `FORCE`.** Rejected: the owner bypasses policies, so the protection would be nominal. `FORCE ROW LEVEL SECURITY` and a non-owner role are both pinned.
- **Database per tenant, or schema per tenant.** Rejected: order and payment data legitimately span merchants (one order, many merchant orders, one payment), and per-tenant databases would make the single checkout transaction and the shared catalogue impossible. Migrations and cross-tenant admin reporting would multiply.
- **Session-level `SET` instead of transaction-local `set_config`.** Rejected: with connection pooling, a session-level setting can survive into the next request and expose another tenant's data.
- **Trusting a `merchant_id` from the request or token.** Rejected: `AGENTS.md` §8 forbids treating a caller-supplied merchant id as authorization.

## Consequences and trade-offs

**Benefits**

- A missed filter in application code does not become a data breach; the policy still restricts the rows.
- The tenancy rule is testable at the database level with the real application role, which is exactly the proof the project must demonstrate.
- Transaction-local context is compatible with pooled connections and with one transaction per request.

**Costs and constraints**

- Every query touching merchant-owned data must run inside a transaction that has set the tenant context. A query outside that scope fails or returns nothing, which will surprise code written without this in mind.
- Policy design is not free. Tenant-scoped reads are straightforward; the platform has legitimate cross-tenant paths that the sources do not resolve: public storefront browsing, customer order history, the admin console, webhook processing, background jobs that scan all tenants, multi-merchant checkout, and merchant fulfilment that needs parent-order information. See OPEN-RLS-2 and its sub-questions OPEN-RLS-4, OPEN-RLS-5 and OPEN-RLS-6.
- Maintenance and migration work must run as the owner role, so two credential sets exist and must be kept separate.
- Policies add query overhead and require indexes that support `merchant_id` predicates.
- Denied access must not leak the existence of another tenant's rows through error messages or timing (`AGENTS.md` §8).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-RLS-1 | What is the policy set for each merchant-owned table — command coverage (`SELECT`/`INSERT`/`UPDATE`/`DELETE`), `USING` vs `WITH CHECK`, and the exact name and type of the tenant setting? | "Enable RLS and `FORCE`" is decided; the actual policies are not written anywhere in the sources. |
| OPEN-RLS-2 | How do legitimate cross-tenant paths operate under `FORCE ROW LEVEL SECURITY` as a non-owner role: public catalogue reads, customer order history, admin console, payment webhooks, worker jobs that scan every tenant (for example reservation expiry), multi-merchant checkout, and merchant access to parent-order information for fulfilment? | Several required flows have no tenant, or need many. Without a decided mechanism (dedicated role, explicit policy, or security-definer function with explicit validation) the feature either breaks or the isolation is weakened ad hoc. The mechanism must preserve the non-owner application role and `FORCE ROW LEVEL SECURITY`; it must not silently grant `BYPASSRLS` or owner privileges. |
| OPEN-RLS-3 | Is a `merchant_id` column to be added to `InventoryReservation` for direct tenant scoping? | The ERD records it as absent in the specification and scoped indirectly; adding it is a schema decision, not an implementation detail. |
| OPEN-RLS-4 | How can a merchant access the parent `Order` information necessary to fulfil its own `MerchantOrder` without gaining unrestricted access to other merchants' order data? | Fulfilment needs the customer/shipping header and the merchant's items, but `Order` has no `merchant_id`. A merchant-scoped projection or equivalent safe mechanism must be investigated; broad `Order` read is not acceptable. |
| OPEN-RLS-5 | What RLS mechanism permits the checkout transaction to read and update merchant-owned inventory and insert merchant-owned orders/items for multiple merchants in one transaction? | Checkout has no single tenant context. The mechanism must preserve the non-owner application role and `FORCE ROW LEVEL SECURITY`; no `BYPASSRLS` or owner privilege may be granted silently. |
| OPEN-RLS-6 | How does a user with multiple `MerchantMember` rows select an active merchant context for a request, and how is that membership validated server-side without treating a caller-supplied `merchant_id` as authorization? | One user may belong to more than one merchant, so the active tenant is not derivable from identity alone; the selection and validation mechanism is unspecified. |
| OPEN-SM-1 | Who may cancel an `Order` in `PENDING_PAYMENT` and in `PAID` — Customer, Admin or both? | The actor set determines whether an admin cross-tenant path is needed in the policies and how cancellation is authorized. |
| OPEN-SM-5 | What happens to `MerchantOrder` rows and `HELD` reservations when the parent order fails, expires or is cancelled? | Any cleanup job will touch rows owned by many merchants and must run under a decided tenancy rule. |

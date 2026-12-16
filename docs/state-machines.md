# MarketHub — State Machines

**Stage:** M0 (discovery documents only)
**Sources:** `markethub-mentor-prompt.md` § "State machines" (authoritative transition list), `docs/prd.md` § 6, `docs/user-stories.md`, `docs/erd.md`
**Scope:** The six state machines named in the project specification: Order, MerchantOrder, Payment, InventoryReservation, Merchant and Product. This document contains no implementation code, SQL or migrations.

## Authority and reading rules

The transition list in `markethub-mentor-prompt.md` is authoritative. If this document and that list disagree, the mentor prompt wins. Story-level conditions come from `docs/user-stories.md`; status fields and relationships come from `docs/erd.md`. Where the sources do not name an actor, a guard or an outcome, this document says so and records the item under **Open specification questions** instead of inventing a rule.

- State names are written exactly as specified: `PENDING_PAYMENT`, `PAYMENT_FAILED`, `REFUND_REQUIRED`, and so on.
- **Terminal** means the approved state machine has no outgoing transition from that state. It does not claim the business can never do anything else; a new outcome would require an approved change.
- Only the transitions listed for a machine are legal. Any unlisted transition is rejected with a domain error and writes no history row (US-16).
- Every legal transition records actor, reason, previous state, next state and timestamp (PRD §6). For `Order` and `MerchantOrder` this is `OrderStatusHistory` (US-16); merchant review decisions are recorded in `AuditLog` (US-19). The specification does not name a history store for Payment, InventoryReservation or Product status changes (OPEN-SM-7). How system-generated transitions are represented in `OrderStatusHistory` is OPEN-SM-10.
- Actors are derived from authenticated identity and authorization, never from client-supplied values. Merchant-side transitions are limited to the acting merchant's own records by application authorization and row-level security (US-18).

### Machine summary

| Machine | Initial state | Terminal states | Legal transitions | Named history mechanism |
|---|---|---|---|---|
| Order | `PENDING_PAYMENT` | `COMPLETED`, `EXPIRED`, `CANCELLED`, `PAYMENT_FAILED` | 6 | `OrderStatusHistory` |
| MerchantOrder | `PENDING` | `DELIVERED`, `CANCELLED` | 6 | `OrderStatusHistory` |
| Payment | `PENDING` | `SUCCEEDED`, `FAILED`, `REFUND_REQUIRED` | 3 | not specified |
| InventoryReservation | `HELD` | `COMMITTED`, `RELEASED`, `EXPIRED` | 3 | not specified |
| Merchant | `PENDING` | `REJECTED` | 4 | `AuditLog` |
| Product | `DRAFT` | none | 3 | not specified |

## 1. Order

`Order` is the customer-facing purchase for the whole cart. Checkout creates it as `PENDING_PAYMENT` together with one `MerchantOrder` per merchant, immutable item snapshots, `HELD` reservations and one `PENDING` payment (US-13). `Order.expires_at` is the order's expiry timestamp; the sources do not state its duration (see §6).

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT : checkout transaction commits

    PENDING_PAYMENT --> PAID : verified payment success
    PENDING_PAYMENT --> PAYMENT_FAILED : verified payment failure
    PENDING_PAYMENT --> EXPIRED : payment window ends
    PENDING_PAYMENT --> CANCELLED : cancellation before payment

    PAID --> COMPLETED : fulfilment complete
    PAID --> CANCELLED : no merchant order has shipped

    COMPLETED --> [*]
    EXPIRED --> [*]
    PAYMENT_FAILED --> [*]
    CANCELLED --> [*]
```

### Order states

| State | Meaning | Terminal |
|---|---|---|
| `PENDING_PAYMENT` | Checkout committed; payment is `PENDING` and stock is held by `HELD` reservations. | No |
| `PAID` | A verified payment success has been processed for the order. | No — can move to `COMPLETED`, or to `CANCELLED` while nothing has shipped |
| `COMPLETED` | Fulfilment is finished. | Yes |
| `EXPIRED` | The payment window ended before a success was processed. | Yes |
| `CANCELLED` | Cancelled before payment, or after payment while no merchant order had shipped. | Yes |
| `PAYMENT_FAILED` | A verified payment failure ended the attempt. | Yes — no retry transition is approved |

### Order transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `PENDING_PAYMENT` → `PAID` | System — payment webhook processor | A verified success event exists for the order's payment; the payment moves to `SUCCEEDED` and stock is still held or is successfully re-reserved (§6). | No |
| 2 | `PENDING_PAYMENT` → `PAYMENT_FAILED` | System — payment webhook processor | A verified failure event exists; the payment becomes `FAILED` and `HELD` reservations are released (US-17). `PAYMENT_FAILED` is the Order state provided for this outcome; no other trigger for it is defined. | Yes |
| 3 | `PENDING_PAYMENT` → `EXPIRED` | System — expiry handling. The process is **not named** in the sources (OPEN-SM-3). | The order's payment window ends before a success is processed. | Yes |
| 4 | `PENDING_PAYMENT` → `CANCELLED` | **Not named** in the sources (OPEN-SM-1) | Cancellation happens before a payment succeeds. | Yes |
| 5 | `PAID` → `COMPLETED` | **Not named** in the sources (OPEN-SM-2) | The fulfilment condition is not specified. The natural reading is that every `MerchantOrder` is `DELIVERED`. | Yes |
| 6 | `PAID` → `CANCELLED` | **Not named** in the sources (OPEN-SM-1) | No `MerchantOrder` is `SHIPPED` or `DELIVERED`. A `CANCELLED` merchant order does not block cancellation. | Yes |

### Order transitions that must be rejected

- `PENDING_PAYMENT` → `COMPLETED` or `DELIVERED`: payment must succeed first, and `DELIVERED` is not an Order state.
- `PAID` → `PAYMENT_FAILED` or `EXPIRED`: failure and expiry are pre-payment outcomes.
- `PAID` → `CANCELLED` once any `MerchantOrder` is `SHIPPED` or `DELIVERED` — the explicit guard in the specification.
- `EXPIRED` → `PAID`: not in the approved list. A late success creates a genuine conflict (OPEN-SM-4, §6).
- Any transition out of `COMPLETED`, `CANCELLED`, `EXPIRED` or `PAYMENT_FAILED`.
- Backwards transitions such as `PAID` → `PENDING_PAYMENT`.
- Any transition not listed in the table above.

### Order notes

- `PAYMENT_FAILED` is terminal in the approved machine; no retry path is defined (OPEN-SM-9).
- An order-level cancellation does not, by any approved rule, change its `MerchantOrder` statuses or define what happens to `HELD` reservations (OPEN-SM-5).
- `Order` transitions write `OrderStatusHistory` with `entity_type = Order`; an illegal attempt writes no history row (US-16).

## 2. MerchantOrder

A `MerchantOrder` is one merchant's part of an order: exactly one merchant and exactly one parent `Order` (ERD). Checkout creates one per merchant in the cart while the parent is still `PENDING_PAYMENT` (US-13). Fulfilment is performed by that merchant only.

```mermaid
stateDiagram-v2
    [*] --> PENDING : created at checkout

    PENDING --> ACCEPTED : merchant accepts
    ACCEPTED --> PACKED : merchant packs
    PACKED --> SHIPPED : carrier and tracking recorded
    SHIPPED --> DELIVERED : delivery confirmed

    PENDING --> CANCELLED : cancel before acceptance
    ACCEPTED --> CANCELLED : cancel before packing

    DELIVERED --> [*]
    CANCELLED --> [*]
```

### MerchantOrder states

| State | Meaning | Terminal |
|---|---|---|
| `PENDING` | Created at checkout and awaiting merchant action. The row exists before payment succeeds. | No |
| `ACCEPTED` | The merchant has accepted its part. | No |
| `PACKED` | The merchant has packed the items. | No |
| `SHIPPED` | Carrier and tracking number recorded; `shipped_at` set (US-18). | No |
| `DELIVERED` | Delivery confirmed; `delivered_at` set (US-18). | Yes |
| `CANCELLED` | Cancelled by the merchant from `PENDING` or `ACCEPTED`. | Yes |

### MerchantOrder transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `PENDING` → `ACCEPTED` | Merchant member (Merchant Staff or Merchant Owner) | The merchant accepts its part. US-18 describes this for a paid order, but the approved transition adds no `Order = PAID` guard (OPEN-SM-5). | No |
| 2 | `ACCEPTED` → `PACKED` | Merchant member (Staff or Owner) | The merchant has packed the items and records the transition reason. | No |
| 3 | `PACKED` → `SHIPPED` | Merchant member (Staff or Owner) | Carrier and tracking number are recorded; `shipped_at` is set (US-18). | No |
| 4 | `SHIPPED` → `DELIVERED` | Merchant member (Staff or Owner) | Delivery is confirmed; `delivered_at` is set (US-18). | Yes |
| 5 | `PENDING` → `CANCELLED` | Merchant member (Staff or Owner) | Cancellation before acceptance; a reason is recorded. | Yes |
| 6 | `ACCEPTED` → `CANCELLED` | Merchant member (Staff or Owner) | Cancellation before packing; a reason is recorded. | Yes |

### MerchantOrder transitions that must be rejected

- `PENDING` → `PACKED`, `SHIPPED` or `DELIVERED`: acceptance comes first.
- `ACCEPTED` → `SHIPPED` or `DELIVERED`: packing and shipping come first.
- `PACKED` → `DELIVERED`: explicitly rejected by US-18, which requires the `SHIPPED` step.
- `PACKED` → `CANCELLED` and `SHIPPED` → `CANCELLED`: cancellation is allowed only from `PENDING` or `ACCEPTED`.
- Any transition out of `DELIVERED` or `CANCELLED`.
- Backwards transitions such as `ACCEPTED` → `PENDING` or `PACKED` → `ACCEPTED`.
- A merchant member acting on another merchant's merchant order: denied by application authorization and row-level security (US-18).
- Merchant Staff editing products or managing the shop: denied (US-18), though this is not a status transition.
- Any transition not listed in the table above.

### MerchantOrder notes

- Every legal transition writes `OrderStatusHistory` with `entity_type = MerchantOrder`; an illegal attempt writes no history row (US-16).
- US-18 names Merchant Staff for the fulfilment steps; PRD §2 also assigns the Merchant Owner responsibility for fulfilling the shop's part, so the actor is written as a merchant member (Staff or Owner).
- Only the owning merchant's merchant order is visible or actionable (US-18). Access to the parent `Order` information needed for fulfilment, without unrestricted access to other merchants' order data, is OPEN-RLS-4.
- Cancelling a merchant order has no specified stock or payment effect. The `CANCELLATION` stock-movement reason exists in the schema, but no source maps it to this transition (OPEN-SM-8).

## 3. Relationship between Order and MerchantOrder

### Creation and cardinality

- One `Order` has one or more `MerchantOrder` rows: one for every merchant represented in the cart (ERD: `ORDER ||--|{ MERCHANT_ORDER`).
- Each `MerchantOrder` belongs to exactly one `Order` and one `Merchant`.
- Both are created in the same checkout transaction, so merchant orders exist while the parent is still `PENDING_PAYMENT` and the payment is still `PENDING` (US-13).
- `Payment` belongs to the `Order`, not to a merchant order: the customer pays once for all shops (ERD).

### Independent status columns

`Order.status` and `MerchantOrder.status` are separate fields with separate transition histories. Neither machine is a projection of the other, and the approved transitions define no automatic propagation between them.

| Event | Order effect | MerchantOrder effect |
|---|---|---|
| Checkout commits | → `PENDING_PAYMENT` | → `PENDING` for each merchant |
| Verified payment success | → `PAID` | unchanged — no approved propagation |
| Verified payment failure | → `PAYMENT_FAILED` (the state provided for this outcome) | unchanged / undefined (OPEN-SM-5) |
| Merchant accepts | unchanged | `PENDING` → `ACCEPTED` |
| Merchant packs, ships, delivers | unchanged | → `PACKED` / `SHIPPED` / `DELIVERED` |
| Merchant cancels its part | unchanged | `PENDING` or `ACCEPTED` → `CANCELLED` |
| Order `PAID` → `CANCELLED` | → `CANCELLED` | unchanged; the guard reads that none is `SHIPPED` or `DELIVERED` |
| Order expires | → `EXPIRED` | unchanged / undefined (OPEN-SM-5) |

### Rules that follow from the approved machines

- A `PAID` order can contain merchant orders in any fulfilment state, including `CANCELLED`. Payment state and fulfilment state are orthogonal.
- Order cancellation after payment is the only transition whose guard reads merchant-order state: it is refused once any merchant order has shipped or been delivered.
- `PAID` → `COMPLETED` is not defined as an automatic roll-up of merchant-order statuses. The sources do not state the completion trigger (OPEN-SM-2).
- A single merchant cancelling its part does not change the parent order's status, and V1 defines no partial-refund or partial-completion state (OPEN-SM-6).

### What the sources do not define

- The status of `MerchantOrder` rows when the parent `Order` expires, fails payment or is cancelled. They remain `PENDING` by the letter of the machine, but US-18 describes fulfilment of a paid order, so whether staff may accept before payment is a product decision (OPEN-SM-5).
- The order status when some or all merchant orders are cancelled (OPEN-SM-6).
- Any cancellation of merchant orders triggered by cancelling the parent order. The only explicit cancellation actor for `MerchantOrder` is the merchant (US-18).

## 4. Payment

A `Payment` belongs to an `Order`; normal checkout creates one `PENDING` payment for the whole multi-shop purchase (US-13, ERD). Only the verified webhook path changes its status. Final states never change (Mentor spec; US-17).

```mermaid
stateDiagram-v2
    [*] --> PENDING : checkout creates payment

    PENDING --> SUCCEEDED : verified success and stock available
    PENDING --> FAILED : verified failure
    PENDING --> REFUND_REQUIRED : late success, stock cannot be re-reserved

    SUCCEEDED --> [*]
    FAILED --> [*]
    REFUND_REQUIRED --> [*]
```

### Payment states

| State | Meaning | Terminal |
|---|---|---|
| `PENDING` | Created at checkout; awaiting a verified provider event. | No |
| `SUCCEEDED` | A verified success event was processed. | Yes |
| `FAILED` | A verified failure event was processed. | Yes |
| `REFUND_REQUIRED` | A success arrived after the reservations expired and stock could not be re-reserved; a refund is owed. | Yes |

### Payment transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `PENDING` → `SUCCEEDED` | System — payment webhook processor | A verified success event; the payment row is locked and not final; stock is still held or has been successfully re-reserved. If re-reservation is impossible, use `REFUND_REQUIRED` instead. | Yes |
| 2 | `PENDING` → `FAILED` | System — payment webhook processor | A verified failure event; `HELD` reservations are released (US-17). The Order machine provides `PAYMENT_FAILED` for this outcome. | Yes |
| 3 | `PENDING` → `REFUND_REQUIRED` | System — payment webhook processor | A verified success arrives after the order's reservations expired, and stock cannot be re-reserved (US-15, US-17). | Yes |

### Payment transitions that must be rejected

- Any transition out of `SUCCEEDED`, `FAILED` or `REFUND_REQUIRED`: all three are final (US-17).
- `SUCCEEDED` → `REFUND_REQUIRED`: a succeeded payment is never reclassified. The refund-required path only applies while the payment is still `PENDING` because the order expired before the webhook arrived.
- `PENDING` → `REFUNDED`: there is no `REFUNDED` state in V1.
- `PENDING` → `EXPIRED`: there is no payment-expiry state.
- A browser or client reporting success without a verified webhook: no transition; the order is not marked `PAID` (US-17).
- A duplicate webhook: deduplicated by `PaymentEvent` uniqueness, no second effect, response 200 (US-17).
- A webhook with an invalid signature or an unacceptable timestamp: rejected before any transition (US-17).
- Any transition not listed in the table above.

### Payment notes

- `REFUND_REQUIRED` is terminal in this machine. V1 has no refund entity, no `REFUNDED` state and no automated refund transition; the state flags work that must be handled outside the approved flow (PRD §7).
- The re-reservation decision must happen **before** the payment leaves `PENDING`. Because `SUCCEEDED` is final, marking success first would make a later `REFUND_REQUIRED` impossible under the approved machine.
- Webhook processing is idempotent: the unique `(provider, provider_event_id)` constraint is the deduplication mechanism (ERD).

## 5. InventoryReservation

A reservation holds stock for one variant against one order. Creation happens in the checkout transaction only when `on_hand - reserved >= quantity`; if the conditional update affects zero rows the whole checkout rolls back and no reservation exists (US-13, US-14). A new reservation is always `HELD`, with an expiry 15 minutes after creation (US-15).

```mermaid
stateDiagram-v2
    [*] --> HELD : checkout reserves stock for 15 minutes

    HELD --> COMMITTED : payment success
    HELD --> RELEASED : payment failure
    HELD --> EXPIRED : expires_at passed

    COMMITTED --> [*]
    RELEASED --> [*]
    EXPIRED --> [*]
```

### InventoryReservation states

| State | Meaning | Terminal |
|---|---|---|
| `HELD` | Stock is reserved and unavailable to other buyers until `expires_at`. | No |
| `COMMITTED` | Payment succeeded; the held stock became a sale. | Yes |
| `RELEASED` | The hold was released because payment failed. | Yes |
| `EXPIRED` | The 15-minute hold elapsed and the reserved quantity was released. | Yes |

### InventoryReservation transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `HELD` → `COMMITTED` | System — payment webhook processor | Verified payment success while the reservation is still `HELD`; `on_hand` and `reserved` are reduced and `SALE` stock movements are written (US-17). | Yes |
| 2 | `HELD` → `RELEASED` | System — payment webhook processor | Verified payment failure; the held quantity is released (US-17). Cancellation is not a specified trigger (OPEN-SM-5). | Yes |
| 3 | `HELD` → `EXPIRED` | System — reservation expiry worker | `expires_at` has passed; the reserved quantity is released (US-15). The worker processes work missed while stopped without duplicate effects (US-15). | Yes |

### InventoryReservation transitions that must be rejected

- `COMMITTED` → `EXPIRED` or `RELEASED`: committing wins; the expiry worker must not touch committed rows.
- `EXPIRED` → `COMMITTED`: explicitly rejected. A late success re-reserves; it cannot revive an expired reservation (US-15, §6).
- `RELEASED` → `COMMITTED` or `EXPIRED`.
- `COMMITTED` → `RELEASED`.
- Any transition to `HELD`.
- Any further transition from `COMMITTED`, `RELEASED` or `EXPIRED` (US-15).
- Any transition not listed in the table above.

### InventoryReservation notes

- The availability invariant (`on_hand >= reserved >= 0`) is enforced by the database, not by this state machine (ERD).
- Expiry is not the same as release-on-failure even though both return stock: `EXPIRED` records that time ran out; `RELEASED` records a failed payment.
- `InventoryReservation` has no `merchant_id` in the specification; it is scoped through `variant_id` and `order_id` (ERD). Whether reservation expiry runs as a database-backed polling loop or a BullMQ repeatable job with database-backed recovery is OPEN-BULL-5. Redis loss must not permanently lose expiry work.

## 6. Reservation expiry and late payment success

These are two different clocks. The 15-minute hold is explicit for reservations (US-15). `Order.expires_at` exists, but the sources do not state its duration, which component moves the order to `EXPIRED`, or whether it coincides with reservation expiry (OPEN-SM-3). Do not assume the two timestamps are identical.

### Success before expiry

1. Checkout commits: `Order = PENDING_PAYMENT`, `Payment = PENDING`, one `HELD` reservation per variant with a 15-minute expiry.
2. Before expiry, a verified success arrives: `Payment → SUCCEEDED`, `Order → PAID`, `HELD → COMMITTED`, stock is decremented and `SALE` movements are written.
3. All three records are now final in their respective machines: the payment cannot change, the order can only complete or be cancelled under its guard, and the reservation cannot change.

### When payment never arrives

4. The expiry worker finds a `HELD` reservation past `expires_at`: `HELD → EXPIRED`, and the reserved quantity is released (US-15). This is terminal.
5. The order has its own `PENDING_PAYMENT → EXPIRED` transition, but the approved sources do not say which process triggers it. The `Payment` machine has no expiry state, so the payment remains `PENDING` (OPEN-SM-3).

### Late success after expiry

6. The expired reservation cannot become `COMMITTED`; US-15 explicitly rejects any transition from `EXPIRED`. The processor therefore "tries to re-reserve" (Mentor spec, checkout flow).
7. If stock cannot be re-reserved, the payment moves `PENDING → REFUND_REQUIRED` (US-15, US-17). That state is final, the order remains `EXPIRED`, and V1 has no automated refund path.
8. If re-reservation succeeds, the specification's success path says to mark the payment `SUCCEEDED` and the order `PAID`, but:
   - an `EXPIRED` reservation cannot be committed, so fresh reservation rows are required; and
   - `EXPIRED` → `PAID` is **not** an approved Order transition.

   This is a contradiction in the approved sources, not something this document may resolve (OPEN-SM-4). It must be decided before implementation.
9. Because `SUCCEEDED` is final, the re-reservation attempt and its outcome must be decided before the payment leaves `PENDING`. Otherwise a successful payment could not become `REFUND_REQUIRED`.

| Moment | Order | Payment | Reservation |
|---|---|---|---|
| Checkout commits | `PENDING_PAYMENT` | `PENDING` | `HELD`, expires at t+15m |
| Success before expiry | `PAID` | `SUCCEEDED` | `COMMITTED` |
| No success by expiry | `EXPIRED` (trigger OPEN-SM-3) | `PENDING` (no expiry state) | `EXPIRED` |
| Late success, no stock available | `EXPIRED` | `REFUND_REQUIRED` | remains `EXPIRED` |
| Late success, stock available | OPEN-SM-4 | `SUCCEEDED` | fresh `HELD` reservations required; OPEN-SM-4 |

Operational consequence: a late success that cannot re-reserve leaves a customer who has paid for an expired order. `REFUND_REQUIRED` is the only approved signal for that outcome, and V1 does not automate the refund.

## 7. Merchant

`Merchant` is the tenant root. A merchant application starts as `PENDING`; only an Admin reviews it (US-19). Merchant status also controls sellability: only an `APPROVED` merchant's variants can be sold (PRD §6).

```mermaid
stateDiagram-v2
    [*] --> PENDING : merchant application submitted

    PENDING --> APPROVED : admin approves
    PENDING --> REJECTED : admin rejects

    APPROVED --> SUSPENDED : admin suspends
    SUSPENDED --> APPROVED : admin reinstates

    REJECTED --> [*]
```

### Merchant states

| State | Meaning | Terminal |
|---|---|---|
| `PENDING` | Application awaiting review. | No |
| `APPROVED` | Merchant may sell; variants are eligible for sale. | No |
| `REJECTED` | Application rejected with a reason. | Yes |
| `SUSPENDED` | An approved merchant is suspended; variants are not sellable. | No — can be reinstated to `APPROVED` |

### Merchant transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `PENDING` → `APPROVED` | Admin | Review passes; `reviewed_by` and `reviewed_at` are recorded and an audit entry is written (US-19). | No |
| 2 | `PENDING` → `REJECTED` | Admin | Review fails; `rejection_reason`, `reviewed_by` and `reviewed_at` are recorded and an audit entry is written (US-19). | Yes |
| 3 | `APPROVED` → `SUSPENDED` | Admin | Suspension decision; an audit entry is written. The merchant's variants immediately become unsellable (US-19). | No |
| 4 | `SUSPENDED` → `APPROVED` | Admin | Reinstatement decision; an audit entry is written (US-19). | No |

### Merchant transitions that must be rejected

- `PENDING` → `SUSPENDED`: explicitly rejected by US-19.
- `REJECTED` → `APPROVED`: explicitly rejected by US-19.
- `REJECTED` → `PENDING` or `SUSPENDED`.
- `APPROVED` → `REJECTED` and `SUSPENDED` → `REJECTED`.
- Self-transitions such as `APPROVED` → `APPROVED`.
- Any review action by a non-Admin (US-19).
- A merchant approving or suspending itself.
- Any transition not listed in the table above.

### Merchant notes

- `REJECTED` is terminal; the approved machine has no re-application or appeal transition.
- `APPROVED` and `SUSPENDED` switch both ways; `SUSPENDED` is not terminal.
- Merchant review decisions are append-only audit entries, distinct from `OrderStatusHistory`.
- Suspending a merchant changes sellability but does not change its products' statuses or any placed order.
- Every review records actor, action, entity type, entity ID, before, after, IP and request ID (US-19).

## 8. Product

A product is created as `DRAFT`. The approved machine allows activation and a reversible archive state; it has no terminal state and no return to `DRAFT`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT : product created

    DRAFT --> ACTIVE : owner activates
    ACTIVE --> ARCHIVED : owner archives
    ARCHIVED --> ACTIVE : owner restores
```

### Product states

| State | Meaning | Terminal |
|---|---|---|
| `DRAFT` | Created but not published. | No |
| `ACTIVE` | Published; eligible for sale if the variant is active and the merchant is `APPROVED`. | No |
| `ARCHIVED` | Withdrawn from sale but retained; can be restored. | No |

### Product transitions

| # | From → To | Actor / system | Business condition | Destination terminal? |
|---|---|---|---|---|
| 1 | `DRAFT` → `ACTIVE` | Merchant Owner | The owner activates the product (US-05). | No |
| 2 | `ACTIVE` → `ARCHIVED` | Merchant Owner | The owner archives the product (US-05). | No |
| 3 | `ARCHIVED` → `ACTIVE` | Merchant Owner | The owner restores the product to sale (US-05). | No |

### Product transitions that must be rejected

- `DRAFT` → `ARCHIVED`: no such transition; a product must be activated first.
- `ACTIVE` → `DRAFT` and `ARCHIVED` → `DRAFT`: the machine does not return to `DRAFT`.
- Merchant Staff activating or editing a product: denied; Staff cannot edit products (US-18).
- Self-transitions such as `ACTIVE` → `ACTIVE`.
- Any transition not listed in the table above.

### Product notes

- `ACTIVE` alone does not make a product sellable. A variant is sellable only if its product is `ACTIVE`, the variant is active and its merchant is `APPROVED` (PRD §6, US-05).
- Product status changes never alter `OrderItem` snapshots; a placed order keeps its original title, SKU, options, price and totals (US-16).
- Archiving is reversible; `DRAFT` is an initial state, not a state that can be re-entered.

## 9. How the machines interact

| Trigger | Direct effect | Explicitly does **not** change |
|---|---|---|
| Verified payment success | Payment → `SUCCEEDED`; Order → `PAID`; reservations → `COMMITTED`; stock sold | MerchantOrder statuses |
| Verified payment failure | Payment → `FAILED`; reservations → `RELEASED`; Order → `PAYMENT_FAILED` (the counterpart state) | MerchantOrder statuses (undefined, OPEN-SM-5) |
| Reservation expiry | Reservation → `EXPIRED`; stock released | Payment (remains `PENDING`); Order expiry trigger is separate and unspecified |
| Admin suspends merchant | Merchant → `SUSPENDED`; variants become unsellable | Product statuses; existing orders |
| Order `PAID` → `CANCELLED` | Order → `CANCELLED` | MerchantOrder statuses (no propagation defined) |
| Product archived | Product → `ARCHIVED`; no longer sellable | Existing order snapshots; merchant order statuses |

No other cross-machine effect is approved. In particular, changing a merchant order to `DELIVERED` does not itself mark the order `COMPLETED`; that transition would need an explicit trigger (OPEN-SM-2).

## 10. Open specification questions

These are gaps or contradictions in the approved sources. They are recorded, not resolved. Implementation must not guess: each needs a human decision and, where it changes a contract, an ADR. The consolidated index of all `OPEN-*` items is `docs/open-questions.md`; this table remains the authoritative statement for the state-machine questions.

| ID | Question | Why it matters |
|---|---|---|
| OPEN-SM-1 | Who may cancel an `Order` in `PENDING_PAYMENT` and in `PAID` — Customer, Admin or both — and what reason is recorded? | The transitions are approved but the actor is unnamed. |
| OPEN-SM-2 | What condition and actor move `PAID` → `COMPLETED`? Is it automatic when every merchant order is `DELIVERED`, or an Admin action? | The terminal state is otherwise unreachable without a guess. |
| OPEN-SM-3 | Which process moves `PENDING_PAYMENT` → `EXPIRED`, when does it run relative to the 15-minute reservation expiry, and does the `Payment` stay `PENDING`? | Two expiry clocks exist; the link between them is not specified. |
| OPEN-SM-4 | When a late success **can** re-reserve stock, what is the Order's state, given `EXPIRED` → `PAID` is not approved? May fresh `HELD` reservations be created for an expired order? | Direct conflict between the late-success requirement and the approved Order transitions. |
| OPEN-SM-5 | What happens to `MerchantOrder` rows and `HELD` reservations when the parent order fails, expires or is cancelled? May a merchant accept before the order is `PAID`? | Merchant orders exist before payment, but no cleanup or guard is defined. |
| OPEN-SM-6 | What is the Order status when one or all merchant orders are `CANCELLED`? Is there a partial-cancellation outcome? | A `PAID` order can contain cancelled merchant orders with no defined roll-up. |
| OPEN-SM-7 | Which history store records `Payment`, `InventoryReservation` and `Product` transitions? PRD §6 requires actor, reason, previous state, next state and timestamp, but only `OrderStatusHistory` (Order/MerchantOrder) and `AuditLog` (merchant review) are named. | The auditability requirement is not fully mapped to storage. |
| OPEN-SM-8 | Does cancelling a `MerchantOrder` restock the variant, and if so does it write a `CANCELLATION` stock movement? | The reason exists in the schema but no flow assigns it. |
| OPEN-SM-9 | May a customer retry payment after `PAYMENT_FAILED`? The payment is final and the order has no retry transition. | Retry would require a new payment and an approved Order transition. |
| OPEN-SM-10 | How are system-generated `Order` and `MerchantOrder` transitions represented in `OrderStatusHistory` — nullable `actor_id`, an actor type, or a designated system user? | The transition tables name system actors (payment webhook, order expiry, reservation expiry), but the history model currently shows only a `User` foreign key and does not settle the representation. |

## Change control

Any new state, transition, actor rule or guard requires an approved ADR and an update to this document, `docs/erd.md` and the relevant user stories. This document deliberately adds none: the 25 transitions listed are the complete set in `markethub-mentor-prompt.md` § "State machines" (Order 6, MerchantOrder 6, Payment 3, InventoryReservation 3, Merchant 4, Product 3).

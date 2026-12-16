# ADR-0008: `PaymentPort` with a fake payment provider

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Ports and adapters", "Checkout flow") and `docs/prd.md` §3, §7. Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Ports and adapters", § "Checkout flow", § "Roadmap" (M8), § "Proofs"; `docs/prd.md` § 3-§ 8; `docs/user-stories.md` US-13, US-15, US-17; `docs/state-machines.md` § 4, § 6; `docs/erd.md` § "Payments, events and asynchronous work"; `AGENTS.md` § 9.
**Related open questions:** OPEN-SM-4 (late success that *can* re-reserve), OPEN-SM-9 (retry after `PAYMENT_FAILED`), OPEN-SM-3 (order expiry relative to reservation expiry), OPEN-PAY-6 (recovery of payment initiation after a post-commit crash) and OPEN-PAY-7 (whether an order may have multiple payments).

## Context

V1 has no real payment integration: "Payments run through a fake provider behind `PaymentPort`; a real provider is a later adapter swap" (PRD §3), and a real provider is explicitly out of scope (PRD §7). The payment behaviour that *is* required is demanding and must be demonstrated:

- the provider is called **only after** the checkout transaction commits (mentor prompt § "Checkout flow", US-13);
- webhooks verify an HMAC signature and an acceptable timestamp before any state change, and a duplicate event returns 200 with no second effect (US-17);
- deduplication rests on the unique `(provider, provider_event_id)` constraint on `PaymentEvent` (ERD, US-17);
- success processing locks the payment, ignores final states, marks the payment `SUCCEEDED`, the order `PAID`, commits reservations with `SALE` stock movements and writes an outbox event; failure marks the payment `FAILED` and releases reservations (US-17, state-machines.md § 4);
- a late success for an expired order tries to re-reserve, and if that is impossible the payment becomes `REFUND_REQUIRED` (US-15, US-17);
- a browser reporting success is not evidence; the order is not `PAID` without a verified webhook (US-17);
- final payment states never change (mentor prompt § "State machines").

Proof 3 ("a replayed webhook: one payment record") is a required demonstration, so the fake provider must be able to replay and fail realistically, not just return success.

## Decision

1. `PaymentPort` is the only boundary through which the application talks to a payment provider. No module calls a provider SDK or HTTP API directly.
2. The V1 adapter is a **fake provider** with an accompanying webhook simulator. A real provider (for example Stripe test mode) is a later adapter swap, exercised by configuration.
3. The checkout transaction creates a `PENDING` payment and commits. The `PaymentPort` call and the resulting provider interaction happen **after** the commit; no external call is made while the checkout transaction is open.
4. Webhook deduplication: Verify the signature and timestamp before processing. Inside a database transaction, insert the PaymentEvent using INSERT ... ON CONFLICT DO NOTHING RETURNING id, relying on the unique (provider, provider_event_id) constraint. If no row is returned, the event is a duplicate: perform no payment or order changes and return HTTP 200. Process the payment effect only when the event was newly inserted, within the same transaction.
5. Processing is transactional and idempotent: lock the payment, ignore final states, apply the success or failure effect, commit reservations or release them, write the outbox event (ADR-0006) in the same transaction.
6. The re-reservation decision is made **before** the payment leaves `PENDING`, because `SUCCEEDED` and `REFUND_REQUIRED` are both final (state-machines.md § 6).
7. The fake provider must implement the same observable contract the real adapter will need: payment creation, an asynchronous outcome delivered as a signed webhook, duplicate delivery, and a failure outcome. The contract is the test surface.
8. No refund, dispute or partial-refund entity exists in V1. `REFUND_REQUIRED` is a flag for work handled outside the approved flow (PRD §7).

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Integrating a real gateway in V1.** Rejected explicitly: PRD §7 excludes a real provider integration, and the port exists precisely to defer it.
- **Calling a provider SDK directly from the payments module.** Rejected: the port is the pinned swap point, and direct calls would leak provider details into business code.
- **Treating the browser redirect or success page as payment confirmation.** Rejected explicitly by US-17 and by the design principle that the server is the source of truth.
- **Processing webhooks without deduplication.** Rejected: replayed events would double-apply success, which is exactly proof 3.
- **Marking the order `PAID` optimistically at checkout and reconciling later.** Rejected: the Order machine only moves `PENDING_PAYMENT` → `PAID` on a verified success (state-machines.md § 1).
- **Calling the provider inside the checkout transaction.** Rejected explicitly: the call happens after commit.

## Consequences and trade-offs

**Benefits**

- The full payment lifecycle can be built and tested with no third-party account, credentials, KYC or network dependency.
- The required failure paths — replay, invalid signature, late success, failure, final-state protection — are all reachable on demand with the simulator.
- Swapping to a real provider is adapter work plus configuration, which is the stated deployment story.

**Costs and constraints**

- The fake provider can drift from real provider behaviour. If its webhook semantics, identifiers or event ordering differ from a real gateway, the swap will not be a pure configuration change. The contract has to be written down and tested (OPEN-PAY-1).
- A public webhook endpoint must verify signatures before doing any work, tolerate duplicate delivery, and reject stale timestamps. An unauthenticated public endpoint is an availability and abuse target.
- `REFUND_REQUIRED` is a terminal state with no automated refund path in V1. Someone must handle it operationally, and the sources do not describe how (OPEN-PAY-2).
- The late-success path contains a genuine contradiction in the approved sources (OPEN-SM-4); the processor cannot be completed correctly for the "re-reservation succeeded" branch until that is resolved.
- The payment amount and currency must be validated against the order rather than trusted from the provider payload or the client (`AGENTS.md` §9); the sources do not describe that check explicitly (OPEN-PAY-3).
- The sources do not define when `provider_payment_id` is assigned, or the relationship between `Payment.idempotency_key` and `IdempotencyKey` (OPEN-PAY-4).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-PAY-1 | What is the fake provider's exact contract: endpoints, event names, identifier formats, signature algorithm, timestamp tolerance, retry and ordering behaviour? | This contract is what the real adapter must also satisfy; without it the "swap by configuration" claim is unverified. |
| OPEN-PAY-2 | Who or what processes `REFUND_REQUIRED` in V1, and is there any record of the refund attempt? | The state exists and is terminal, but no refund entity, action or runbook is specified. |
| OPEN-PAY-3 | Is the webhook amount/currency verified against the stored `Payment` before a state change? | A tampered or mismatched amount must not be able to mark an order paid. |
| OPEN-PAY-4 | When is `provider_payment_id` assigned, and is `Payment.idempotency_key` the same value as the checkout `IdempotencyKey.key`? | Payment reconciliation and duplicate detection depend on this. |
| OPEN-PAY-5 | Is the webhook endpoint rate limited, and how are oversized or malformed payloads rejected? | It is one of the few unauthenticated write paths in the system. |
| OPEN-PAY-6 | How is payment initiation recovered if the API process dies after the checkout transaction commits but before `PaymentPort` is called? | The committed order and `PENDING` payment exist, but no provider attempt may have happened; no durable payment-initiation mechanism is specified. |
| OPEN-PAY-7 | May an `Order` have multiple `Payment` records, especially after `PAYMENT_FAILED` if a retry is later approved, and what is the resulting invariant? | The ERD deliberately omits a unique `order_id` constraint; the retry model and the one-payment-per-attempt rule are not decided. |
| OPEN-SM-4 | When a late success **can** re-reserve stock, what is the order's state, given `EXPIRED` → `PAID` is not approved? | The success branch of the late-webhook path cannot be implemented as specified until this is decided. |
| OPEN-SM-9 | May a customer retry payment after `PAYMENT_FAILED`? | Retry needs a new payment and an approved order transition; none exists today. |
| OPEN-SM-3 | Which process expires orders, and when relative to the 15-minute reservation expiry? | The late-success path depends on whether the order is still `PENDING_PAYMENT` or already `EXPIRED`. |

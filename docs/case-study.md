# MarketHub Case Study (M14)

## The problem

Anyone can open a shop online; what a marketplace actually has to guarantee is harder:
* the same physical unit must never be sold twice, even when two customers click at once;
* a double-clicked checkout must create one order, not two;
* a replayed payment webhook must not pay for an order twice;
* Shop A must never see Shop B's data — even if application code has a bug;
* a placed order must remember its original price forever;
* losing the background worker must lose no committed work.

MarketHub is a deliberately scoped V1 of that problem: one country (Pakistan, PKR stored as
integer paisa), one fake payment provider, English UI, no returns/promotions/mobile app —
so the interesting engineering (transactions, tenancy, idempotency, async reliability) can be
done properly instead of spread thin.

## Architecture in one paragraph

A modular monolith (ADR-0001) run as two NestJS processes — HTTP API and background worker —
over one PostgreSQL 18 database, with Redis/BullMQ for jobs, an S3-compatible store behind a
storage port, and a Next.js web app. API and web share one origin through Nginx (ADR-0010) so
httpOnly cookies work everywhere. Cross-process work flows through a transactional outbox
(ADR-0006): the checkout transaction writes the order, stock reservations, a pending payment
**and** the outbox event atomically; the worker's relay then publishes to BullMQ with retries
and a dead-letter path. Providers are ports (`StoragePort`, `PaymentPort`, `MailPort`,
`SearchPort`), so production swaps are environment variables (ADR-0012).

## The hard parts, and how each is answered

**Checkout without overselling or double orders.** One DB transaction claims the
`Idempotency-Key`, locks variant rows in a fixed order, rechecks sellability/price from
authoritative rows, and reserves stock with a conditional update
(`reserved = reserved + q WHERE on_hand - reserved >= q`); zero updated rows rolls everything
back. Only *after* commit is the payment provider called (ADR-0008). Proofs: two-buyers-one-unit
and double-submit tests in `apps/api/test/checkout.spec.ts`.

**Tenant isolation that survives buggy code.** Every merchant-owned table carries
`merchant_id`, constraints live in Postgres, and Row-Level Security with `FORCE ROW LEVEL
SECURITY` plus transaction-local `set_config` tenant context means even a forgotten `WHERE`
clause returns somebody else's nothing — provided the app connects as the non-owner role,
which CI enforces by running the whole suite as that role (ADR-0003).

**Payments that can't be double-processed.** Webhooks are HMAC-verified over the raw body,
deduplicated by a `(provider, provider_event_id)` unique constraint, and applied under a
payment-row lock that ignores final states. A late success for an expired order becomes
`REFUND_REQUIRED` when stock can't be re-reserved; the contradictory branch is documented as
OPEN-SM-4 rather than silently invented.

**Async work that survives restarts.** The outbox relay claims rows `FOR UPDATE SKIP LOCKED`,
marks them published only after enqueue, and dead-letters after bounded attempts; BullMQ jobs
are idempotent. Stopping the worker mid-flight loses nothing (proof 7).

**Observability (M13).** OpenTelemetry traces follow a checkout from the API span, through the
`traceparent` stored on the outbox row, into the worker's consumer span; Prometheus metrics
(checkout attempts/outcomes, latency, orders created, worker jobs, outbox publish/fail)
feed a provisioned Grafana checkout dashboard; hardened non-root images and a complete CI
pipeline (lint/typecheck/build/tests/e2e/container builds) plus Dependabot keep it shippable
(ADR-0011/0012).

## What I'd do differently / what's next

Byte-size and honest limits: the current images copy the pruned workspace tree (≈1.06 GB for
API/worker as built locally) — a `pnpm deploy` distillation would shrink them. OPEN-SM-4
needs a product decision before the late-payment success branch can exist. Search is
Postgres full-text first with Elasticsearch behind the same port (ADR-0009); checkout does not
yet charge shipping (no tariff in V1 spec). Returns, disputes, promotions and a real payment
adapter are post-V1 by design, not oversights.

## Evidence

Every claim above maps to a test or a record in this repository: `apps/api/test/*.spec.ts`
(checkout, payments, merchants/RLS, authorization matrix, catalog, inventory/cart, admin,
identity), `apps/web/tests/` + Playwright e2e journeys, `load-tests/` (k6), ADRs 0001–0012,
and the M12 `SECURITY_CHECKLIST.md`. Where something is *not* proven (e.g. a full production
boot, a recorded demo video), the docs say so instead of implying it.

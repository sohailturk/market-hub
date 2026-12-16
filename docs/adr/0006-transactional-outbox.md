# ADR-0006: Transactional outbox pattern

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Checkout flow", "Entities and key fields") and `docs/prd.md` §5. Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Checkout flow", § "Entities and key fields", § "Roadmap" (M9); `docs/prd.md` § 5, § 8; `docs/user-stories.md` US-13, US-15, US-17, US-20; `docs/erd.md` § "Payments, events and asynchronous work"; `AGENTS.md` § 11.
**Related open questions:** OPEN-SM-2 (whether `PAID` → `COMPLETED` is event-driven), OPEN-SM-3 (which process expires orders), OPEN-SM-5 (merchant order and held-reservation cleanup when the parent order fails, expires or is cancelled), OPEN-SM-6 (order roll-up when merchant orders are cancelled), OPEN-SM-7 (history store for `Payment` and `InventoryReservation`), OPEN-SM-8 (whether cancelling a merchant order writes a `CANCELLATION` stock movement), OPEN-PAY-6 (recovery of payment initiation after a post-commit crash).

## Context

The platform must never lose a committed order, and events that follow a commit must eventually happen: emails, notifications and SSE delivery, search indexing, cache invalidation (US-20, M11, M9). The dangerous window is between "the database transaction committed" and "the side effect was handed to the queue". If the process dies in that window, the business change exists but the notification, email or index update never occurs. The reverse mistake — sending the email inside the transaction and then rolling back — is equally wrong.

The sources fix the mechanism: `OutboxEvent(aggregate_type, aggregate_id, type, payload, trace_context, published_at, attempts)` is written **in the same transaction** as the business change, and "an outbox relay turns outbox rows into idempotent BullMQ jobs (emails, notifications, search indexing, cache invalidation) with retries, a dead-letter queue and a replay tool". The relay uses `FOR UPDATE SKIP LOCKED` to claim work. The ERD gives a different reason for the polymorphic reference: the outbox row is written in the same transaction as the business change and is relayed asynchronously, and the specification does not define the aggregate reference as a foreign key. The ERD does not cite `SKIP LOCKED` as the rationale.

`AGENTS.md` §11 states the constraints: the outbox row is written in the same transaction as the business change; the relay must safely claim work, tolerate multiple workers, retry transient failures, and expose failed or dead-lettered work for inspection and replay; at-least-once delivery plus idempotent processing, never "exactly once".

## Decision

1. Every event that must not be lost after a commit is written as an `OutboxEvent` row **in the same database transaction** as the business change. If the transaction rolls back, no event exists; if it commits, the event exists.
2. The relay claims pending rows using FOR UPDATE SKIP LOCKED inside a database transaction. The row lock remains held until the publish attempt and its corresponding database bookkeeping are completed.

3. The relay publishes each claimed row as an idempotent BullMQ job, records the attempt, and sets published_at only after publishing succeeds. If the process crashes after publishing but before the database transaction commits, the event may be published again. This is expected at-least-once delivery; consumers must safely handle duplicates.
4. Transient failures are retried. Work that exhausts its retries is exposed for inspection and replay, consistent with `AGENTS.md` §11 and the worker's dead-letter queue.
5. `trace_context` is carried from the originating request so a side effect can be traced back to the request that caused it (M13 observability).
6. Consumers are idempotent. A duplicate event, a relay retry or a BullMQ retry must not duplicate a business effect.
7. The outbox carries events, not decisions. Business state transitions still happen in their owning module's transaction; the outbox row is how the rest of the system learns about them.
8. The direct payment-provider call after checkout commit is specified separately (ADR-0008). It is not replaced by the outbox in V1; the outbox covers the durable asynchronous effects named above. Recovery if the API process dies after the commit but before the provider call is OPEN-PAY-6.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Publish directly to the queue after commit, without an outbox row.** Rejected: a crash between commit and publish loses the event permanently, which contradicts "a committed order is never lost" and proof 7.
- **Publish inside the transaction.** Rejected: the message can be delivered while the database transaction later rolls back, producing an effect for an order that does not exist.
- **Two-phase commit or an XA transaction across PostgreSQL and Redis.** Rejected: the queue is not transactional with the database, and distributed commit would add a heavy dependency for a problem an outbox already solves.
- **Database triggers that write directly to an external queue.** Rejected: it hides the contract from the application, cannot carry application-level trace context cleanly, and makes retries and replay opaque.
- **Exactly-once delivery.** Rejected explicitly by `AGENTS.md` §11; the design is at-least-once plus idempotent consumers.

## Consequences and trade-offs

**Benefits**

- No committed business change can silently lose its follow-up effect.
- The relay is restartable and horizontally safe, and it demonstrates the required stop-the-worker recovery.
- Events are replayable from the durable table, including work missed while the worker was stopped (US-15, US-20).
- Tracing survives the process boundary through `trace_context`.

**Costs and constraints**

- Effects are eventually consistent: a notification, email or index update arrives after the commit, not with it. UI and tests must tolerate that delay.
- Every consumer must be idempotent, and the "already applied" record has to be designed per job type. This is the main source of subtle bugs.
- The outbox table grows continuously. Retention and cleanup are not specified (OPEN-OUTBOX-1), and unbounded growth will hurt the relay.
- The relay is a latency and throughput chokepoint; a stalled relay delays every downstream effect even though the business data is correct.
- Payload schemas evolve while old rows may still be unpublished, so consumers must tolerate earlier payload shapes (OPEN-OUTBOX-2).
- `attempts` plus `published_at` is the only delivery bookkeeping in the specified entity: there is no explicit dead-letter marker, failed reason or next-attempt timestamp in the ERD, so dead-lettering lives in BullMQ, not in `OutboxEvent` (OPEN-OUTBOX-3).
- Ordering is not guaranteed by the design. Two events for the same aggregate can be processed out of order, and the sources do not state an ordering requirement (OPEN-OUTBOX-4).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-OUTBOX-1 | What is the retention and cleanup policy for published and dead-lettered outbox rows? | Unbounded growth degrades the relay and bloats backups. |
| OPEN-OUTBOX-2 | How are event payloads versioned, and must consumers tolerate older shapes? | Old rows can be relayed after a deploy that changed the payload. |
| OPEN-OUTBOX-3 | Does `OutboxEvent` need explicit failure state (reason, next attempt, dead-lettered marker), or is BullMQ the only place failures live? | It determines whether failed work is diagnosable from PostgreSQL alone, which the replay tool depends on. |
| OPEN-OUTBOX-4 | Is per-aggregate ordering required (for example, order created before order cancelled)? | If it is, the relay needs a design the sources do not currently describe. |
| OPEN-SM-2 | What condition and actor move `PAID` → `COMPLETED`? | If completion is automatic when every merchant order is `DELIVERED`, it must arrive as an event; if it is an Admin action, no event is needed. |
| OPEN-SM-3 | Which process moves `PENDING_PAYMENT` → `EXPIRED`, and when? | Order expiry is a natural outbox/job trigger, but no owner is named. |
| OPEN-SM-5 | What happens to `MerchantOrder` rows and `HELD` reservations when the parent order fails, expires or is cancelled? | If cleanup is required, it is asynchronous work that must be driven by an event. |
| OPEN-SM-6 | What is the order status when one or all merchant orders are `CANCELLED`, and is partial cancellation a distinct outcome? | Any roll-up or compensation between the two machines would need an event and a rule; neither exists in the approved sources. |
| OPEN-SM-7 | Which history store records `Payment` and `InventoryReservation` transitions? | Audit history may be written synchronously as rows or derived from outbox events; the answer changes this design. |
| OPEN-SM-8 | Does cancelling a `MerchantOrder` restock the variant and write a `CANCELLATION` stock movement? | If it does, that is a business effect that must be committed with the transition and may need an event. |

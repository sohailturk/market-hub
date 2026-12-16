# ADR-0005: Redis and BullMQ for background jobs

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Stack (pinned choices)", "Checkout flow"). Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Checkout flow", § "Roadmap" (M9); `docs/prd.md` § 5, § 8; `docs/user-stories.md` US-06, US-15, US-20; `AGENTS.md` § 11.
**Related open questions:** OPEN-SM-3 (which process expires orders), OPEN-SM-9 (payment retry after `PAYMENT_FAILED`).

## Context

Several required behaviours are asynchronous and must survive failure: email dispatch, in-app and Server-Sent Events notifications (US-20), search indexing (US-08, M11), cache invalidation, file validation and image variant generation (US-06), and reservation expiry (US-15). The sources also require retries, a dead-letter queue and a replay tool, and they demand a specific recovery property: "with the worker stopped, jobs resume without duplicates" (proof 7; `AGENTS.md` §11).

The stack pins "Redis 8 with ioredis, BullMQ" and describes "an outbox relay [that] turns outbox rows into idempotent BullMQ jobs (emails, notifications, search indexing, cache invalidation) with retries, a dead-letter queue and a replay tool". It also pins the reservation expiry mechanism: "a repeating worker job expires HELD reservations past expires_at using FOR UPDATE SKIP LOCKED".

`AGENTS.md` §11 states the governing reliability rule: do not assume exactly-once delivery from a queue; design for at-least-once delivery plus idempotent processing.

## Decision

1. Redis 8, accessed through `ioredis`, is the backing store for BullMQ queues and jobs.
2. BullMQ runs in the worker process (ADR-0001). It carries retries with backoff, a dead-letter queue for exhausted work, and a replay tool for inspecting and re-running failed work.
3. Every job is **idempotent**. Duplicate execution must not duplicate a business effect (`AGENTS.md` §11). Job-level idempotency is derived from the business key carried by the outbox event (ADR-0006), not from "this job ran once".
4. Reservation expiry is a repeating worker responsibility that selects `HELD` reservations past `expires_at` using `FOR UPDATE SKIP LOCKED`, and processes work missed while the worker was stopped without duplicate effects (US-15). Whether the scheduler is a database-backed polling loop or a BullMQ repeatable job with database-backed recovery is OPEN-BULL-5.
5. Redis is not a system of record. No order, stock, payment or tenant fact lives only in Redis. If Redis is unavailable, outbox-backed work remains recorded in PostgreSQL and can be relayed when Redis recovers. Reservation expiry must recover missed work by scanning eligible records when processing resumes; if the scheduler itself can be lost with Redis, it must be recreated so expiry work is not permanently lost (OPEN-BULL-5).
6. Failures are surfaced, not swallowed: a failed job is retried, then dead-lettered, and remains inspectable and replayable (`AGENTS.md` §11).
7. Cache usage of Redis is separate from job usage; both are pinned by M11 ("Redis and Next.js tagged caching"), but caching is not part of this decision's responsibility.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **In-process timers or `setInterval` in the API.** Rejected: work is lost on restart or deploy, there are no retries, no visibility and no dead-letter path, which contradicts US-15 and proof 7.
- **A PostgreSQL-only queue using `FOR UPDATE SKIP LOCKED` for everything.** Technically viable and already used for the outbox relay, but the stack pins BullMQ for jobs, and BullMQ provides retries, backoff, delayed jobs and a dead-letter view that would otherwise be rebuilt.
- **A cloud queue such as SQS.** Rejected: not the pinned stack, and it would add a provider dependency V1 does not need.
- **Polling cron jobs for each responsibility.** Rejected: replaces one queue with many schedulers, and still needs retry and dead-letter handling.
- **Assuming exactly-once execution.** Rejected explicitly by `AGENTS.md` §11.

## Consequences and trade-offs

**Benefits**

- Retries, backoff, delayed/repeating jobs and a dead-letter queue come from the library instead of custom code.
- The worker can be stopped and restarted, and committed work resumes; the stop-the-worker test is directly demonstrable.
- Job failure is observable and replayable, which supports "every failure leaves a state a human can understand and fix" (mentor prompt § Principles).

**Costs and constraints**

- At-least-once delivery makes every consumer responsible for idempotency. This is a permanent design obligation, not a one-off task.
- Redis is another stateful component to run, secure, monitor and back up. Its durability configuration (AOF/RDB, replicas) is not specified, so a Redis restart could lose queued-but-unprocessed jobs; only work still in the outbox is guaranteed (OPEN-BULL-2). If reservation expiry uses a BullMQ repeatable schedule, that schedule must be recoverable from durable state; see OPEN-BULL-5.
- Job payloads must stay small and self-describing; large payloads should reference rows by id.
- Two stores to operate means two failure modes. A Redis outage delays emails and notifications but must not corrupt orders; that invariant has to be tested.
- Queue and job naming, retry counts, backoff policy and dead-letter thresholds are unspecified and are part of the contract surface (OPEN-BULL-1).
- Redis is also used for rate limiting (`rate-limiter-flexible`), so an outage affects authentication endpoints as well as background work.

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-BULL-1 | What are the queue names, job names, retry counts, backoff policy and dead-letter threshold? | These become operational contract; changing them later requires draining or migrating queues. |
| OPEN-BULL-2 | What Redis durability and availability configuration is required (persistence mode, replicas, eviction policy)? | An eviction policy that drops queue keys would silently lose work. |
| OPEN-BULL-3 | What idempotency key does each job type use, and where is the record of "already applied"? | At-least-once delivery is only safe if each job can recognize a prior application. |
| OPEN-BULL-4 | Is the reservation expiry job a single global repeatable job or one per merchant, and how does it read across tenants under RLS? | It must scan every tenant's held reservations, which interacts directly with OPEN-RLS-2. |
| OPEN-BULL-5 | Is reservation expiry implemented as a database-backed polling loop or a BullMQ repeatable job with a database-backed recovery mechanism, and how is the schedule recreated if Redis loses it? | Redis loss must not permanently lose expiry work; the scheduler choice and recovery mechanism are not decided. |
| OPEN-SM-3 | Which process moves `PENDING_PAYMENT` → `EXPIRED`, and when relative to reservation expiry? | Reservation expiry is a worker job, but order expiry has no named owner. |
| OPEN-SM-9 | May a customer retry payment after `PAYMENT_FAILED`? | If retry is allowed, it needs a new payment and a scheduled or user-triggered job; today the approved machine has no such path. |

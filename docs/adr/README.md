# MarketHub — Architecture Decision Records

**Stage:** M0 (discovery documents only)
**Sources of these records:** `markethub-mentor-prompt.md` (authoritative project specification), `docs/prd.md`, `docs/user-stories.md`, `docs/erd.md`, `docs/state-machines.md`, and `AGENTS.md` (engineering rules).

## What these records are

An ADR records one architectural decision that has already been made, why it was made, what it rules out, and what it costs. These records document decisions that are **fixed by the project specification**, mainly the "Stack (pinned choices)" and "Architecture" sections of `markethub-mentor-prompt.md`. They do not introduce new decisions.

When a source does not settle something, the record says so and marks it `OPEN`. An `OPEN` item is not a decision and must not be implemented from. It needs a human decision, and if that decision changes a contract, a new or superseding ADR.

## Status meaning

| Status | Meaning |
|---|---|
| `Accepted` | The decision is fixed by the project specification and is the approved direction for the stated milestone. Approval evidence is the cited source text; no separate named human sign-off is recorded in the repository. Changing it requires a new ADR and mentor approval. |
| `Proposed` | Written for review; not yet approved. None of the current records use this status. |
| `Superseded by ADR-NNNN` | Replaced by a later record. |
| `OPEN` | Not decided. Recorded as a question, not a choice. |

Each accepted record notes that it is **fixed by the project source**, not separately signed off. `AGENTS.md` §15 requires that decisions record who approved them. The repository's approval evidence is the cited project source text; no separate named human sign-off is recorded, and none is claimed here.

## Traceability

- Each ADR cites the exact source sections it rests on.
- Each ADR links the `OPEN-SM-*` questions from `docs/state-machines.md` §10 that depend on, or are blocked by, that decision.
- Each ADR lists its own `OPEN-*` items with a stable local ID.
- `docs/open-questions.md` is the consolidated index of every `OPEN-*` item. The source document remains the authoritative statement of each question.
- A decision that changes a state, transition, actor rule or guard also requires an update to `docs/state-machines.md`, `docs/erd.md` and the affected user stories (state-machines.md § "Change control").

## Index

| ADR | Decision | Status |
|---|---|---|
| [ADR-0001](0001-modular-monolith-api-and-worker.md) | Modular monolith with separate API and worker processes | Accepted |
| [ADR-0002](0002-postgresql-and-prisma-migrations.md) | PostgreSQL as the primary database; Prisma with hand-written SQL migrations where needed | Accepted |
| [ADR-0003](0003-postgresql-rls-tenant-isolation.md) | PostgreSQL row-level security and tenant isolation | Accepted |
| [ADR-0004](0004-access-jwt-and-rotating-refresh-tokens.md) | Short-lived access JWT plus rotating opaque refresh tokens | Accepted |
| [ADR-0005](0005-redis-and-bullmq.md) | Redis and BullMQ for background jobs | Accepted |
| [ADR-0006](0006-transactional-outbox.md) | Transactional outbox pattern | Accepted |
| [ADR-0007](0007-s3-storage-port.md) | S3-compatible object storage through `StoragePort` | Accepted |
| [ADR-0008](0008-payment-port-fake-provider.md) | `PaymentPort` with a fake payment provider | Accepted |
| [ADR-0009](0009-postgres-search-fallback.md) | PostgreSQL search fallback behind `SearchPort` | Accepted |
| [ADR-0010](0010-nginx-single-origin.md) | Nginx single-origin deployment | Accepted |
| [ADR-0011](0011-observability-opentelemetry-prometheus-grafana.md) | OpenTelemetry traces (API → outbox → worker), Prometheus metrics, Grafana checkout dashboard | Accepted |
| [ADR-0012](0012-hardened-containers-and-production-deployment.md) | Hardened container images, complete CI + Dependabot, production deployment by env-var adapter swap | Accepted |

## Numbering and naming

- Files are `NNNN-short-title.md`, numbered from `0001` in the order they were recorded.
- Numbers are never reused. A replaced record stays in place and is marked `Superseded by ADR-NNNN`.
- New ADRs are appended with the next free number.

## Not yet covered

The records below cover the architecture decisions the task named. Other decisions are fixed by the sources but do not have a record yet. Writing them is separate work, not implied by this index:

- The checkout transaction and its ordering (idempotency key claim, fixed row-lock order, conditional reservation, snapshotting, provider call after commit). Currently specified in `docs/prd.md` §6, US-13 and US-14 and `markethub-mentor-prompt.md` § "Checkout flow".
- Money handling: integer minor units, server-side recomputation and `commission_bps` snapshotting.
- State-machine enforcement and history storage, including the unresolved storage question OPEN-SM-7.
- Webhook deduplication and payment event processing details beyond the port boundary.

## Relationship between the records

- ADR-0001 defines the process split; ADR-0005 explains how asynchronous work runs inside the worker process.
- ADR-0006 is how the API and worker hand work to each other without losing it; ADR-0005 is the transport ADR-0006 publishes into.
- ADR-0002 defines the database and migration workflow; ADR-0003 is the tenancy enforcement that workflow must carry.
- ADR-0004, ADR-0007, ADR-0008 and ADR-0009 are the four ports and the auth model; ADR-0010 is the single public entrypoint that makes the cookie session viable.

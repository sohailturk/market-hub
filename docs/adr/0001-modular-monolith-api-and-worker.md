# ADR-0001: Modular monolith with separate API and worker processes

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Architecture", "Stack (pinned choices)"). Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Architecture", § "Checkout flow", § "Roadmap"; `docs/prd.md` § 4-§ 5; `docs/user-stories.md` US-06, US-13, US-15, US-20; `AGENTS.md` § 6.
**Related open questions:** OPEN-SM-2 (who triggers `PAID` → `COMPLETED`), OPEN-SM-3 (which process moves an order to `EXPIRED`).

## Context

MarketHub's correctness requirements are transactional. One checkout request must verify availability, reserve stock, create an order, split it into one merchant order per shop, snapshot the items, create a pending payment and emit an event inside a single database transaction; if any reservation fails, everything rolls back (PRD §6, US-13, US-14). Merchant isolation must hold "even if application code has a bug" (mentor prompt § Principles). Both requirements argue for one database and one domain model, not for a network boundary in the middle of checkout.

At the same time, a meaningful part of the work must happen without a user request and must survive a restart: magic-byte file validation and image variant generation (US-06), reservation expiry (US-15), outbox relay, asynchronous notification processing and event production (with SSE delivery to connected clients handled separately) (US-20), email sending and search indexing. A committed order must never be lost and committed work must resume after the worker restarts (PRD §5, §8).

The project fixes the runtime shape explicitly: "a modular monolith run as two processes (API and worker)", with modules `identity`, `merchants`, `catalog`, `files`, `inventory`, `cart`, `checkout`, `orders`, `payments`, `notifications`, `search`, `admin`, `platform`; "a module uses another only through its exported service"; and "only the checkout module changes inventory, cart and orders together, in one transaction". `AGENTS.md` §6 restates the same boundaries as engineering rules.

## Decision

1. One codebase, one PostgreSQL database and one domain model, deployed as two runtime processes: an HTTP API and a background worker. Both are NestJS 11 applications built from the same module code, as pinned by the stack line "API and worker: NestJS 11".
2. Modules are in-process boundaries. A module exposes an exported service or interface. Other modules must not import its repositories, Prisma models or internal helpers, and must not reach it over the network.
3. Only the checkout module coordinates cart, inventory, reservations and order creation, and it does so in one database transaction.
4. Cross-module follow-up work is asynchronous, driven by the transactional outbox (ADR-0006), not by a chain of direct in-transaction calls.
5. External providers sit behind ports: `StoragePort` (ADR-0007), `PaymentPort` (ADR-0008), `MailPort`, and `SearchPort` (ADR-0009). Modules depend on the port, not on an SDK.
6. The worker owns the asynchronous responsibilities named in the sources: file validation, reservation expiry, outbox relay, asynchronous notification processing and event production, email dispatch and search indexing.
7. Repository layout is `apps/api`, `apps/web`, `packages/contracts` (shared zod schemas and types), `packages/config`, `infra`, `docs`.
8. New services, queues, caches, adapters or abstractions are added only when the current milestone or task requires them (`AGENTS.md` §6). The process split is not a licence to grow modules into services.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Microservices per module.** Rejected: checkout spans cart, inventory and orders, and splitting them would replace one ACID transaction with a distributed transaction or saga, contradicting "only the checkout module changes inventory, cart and orders together, in one transaction" and the overselling and double-submit guarantees (US-13, US-14). It would also add operational surface the V1 scope does not justify.
- **One process serving HTTP and running jobs.** Rejected: a long or failing job delays requests, and restarting that process to deploy or recover also kills the API. The sources require two processes and demonstrate recovery by stopping the worker while the API keeps working (US-15, US-20, proof 7).
- **Serverless functions instead of a worker.** Rejected: the design relies on long-running database transactions, connection pooling, row locks, `FOR UPDATE SKIP LOCKED`, transaction-local tenant context and repeatable background jobs, none of which map cleanly onto short-lived invocations.
- **A second worker codebase with its own copy of the domain.** Rejected: it would duplicate state machines, money handling and tenancy rules, and the source says one modular monolith.
- **Module boundaries enforced only by folder names.** Not sufficient on its own; see the open items below.

## Consequences and trade-offs

**Benefits**

- Checkout keeps one ACID transaction, and stock, order and payment invariants are enforced in one place.
- Shared contracts and one deployable reduce version skew between request handling and background work.
- The worker can be stopped and restarted without losing committed work, because durable state lives in PostgreSQL and the outbox (ADR-0006).
- Fewer moving parts than a service mesh, and a single database to back up and reason about.

**Costs and constraints**

- Scaling is coarse. The API and worker scale as whole processes; there is no per-module scaling, and a hot module drives the cost of the entire process.
- A slow module or query can degrade the whole application, since all modules share one process, one connection pool and one database.
- Module boundaries are conventions, not compiler-enforced. Nothing in the sources specifies an import-graph check, lint rule or package-per-module layout.
- Both processes must run compatible code against one schema. The sources do not define a rolling-deploy or version-skew policy, so an API running new code against an old worker (or the reverse) is currently unguarded.
- The worker needs the same telemetry, health and shutdown discipline as the API (`AGENTS.md` §4; observability is M13).
- The split invites scope creep into extra processes; `AGENTS.md` §6 is the guard, not the architecture itself.

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-WORKER-1 | What is the worker's exact packaging and entrypoint, and which module owns each background responsibility (file validation, reservation expiry, relay, notifications, indexing)? | The sources name the jobs but not their module ownership, and several of them read across tenants (see ADR-0003). |
| OPEN-WORKER-2 | How are module boundaries enforced — lint rule, package boundaries, or review only? | Without enforcement, the monolith degrades into a tangle and the "exported service only" rule is unverifiable. |
| OPEN-WORKER-3 | What is the deploy policy for API and worker against one schema during a release? | A schema change or a changed port contract can break the process that was not deployed at the same time. |
| OPEN-WORKER-4 | Which process owns SSE connection lifecycle, and how are notification events produced by the worker made available to connected API clients? | US-20 requires real-time delivery to connected clients, but the worker produces events asynchronously; the handoff between them is unspecified. |
| OPEN-SM-2 | What condition and actor move `PAID` → `COMPLETED`? | The answer decides whether completion is an Admin HTTP action or an automatic worker/outbox transition, so it decides which process owns it. |
| OPEN-SM-3 | Which process moves `PENDING_PAYMENT` → `EXPIRED`, and when relative to reservation expiry? | The transition is approved but the owning process is unnamed; the process split is where it must live. |

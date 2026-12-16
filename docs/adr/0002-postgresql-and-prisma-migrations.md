# ADR-0002: PostgreSQL as the primary database; Prisma with hand-written SQL migrations where needed

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Stack (pinned choices)", "Database conventions"). Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Database conventions", § "Entities and key fields"; `docs/prd.md` § 5-§ 6; `docs/erd.md` § "Constraints and conventions not visible in Mermaid"; `AGENTS.md` § 5, § 7.
**Related open questions:** OPEN-SM-7 (which history store records `Payment`, `InventoryReservation` and `Product` transitions).

## Context

PostgreSQL holds the business facts that must never be wrong: stock, reservations, orders, immutable item snapshots, commission, payment state and audit records. Several guarantees are stated as database guarantees, not application intentions:

- availability never negative, enforced by `CHECK (on_hand >= reserved AND reserved >= 0)` (ERD, US-09);
- uniqueness of SKU per merchant, order number, cart line per variant, payment event per provider event, and checkout idempotency per `(user_id, scope, key)` (ERD);
- row-level security with `FORCE ROW LEVEL SECURITY`, a non-owner application role and transaction-local tenant context (PRD §5, `AGENTS.md` §8);
- conditional stock updates, fixed-order row locking and `FOR UPDATE SKIP LOCKED` (US-14, mentor prompt § "Checkout flow");
- append-only `StockMovement` and `AuditLog` (ERD, US-09, US-19);
- UUID v7 identifiers via PostgreSQL `uuidv7()`, `timestamptz` timestamps and money as `bigint` minor units plus a three-letter currency (mentor prompt § "Database conventions"; ERD).

Prisma cannot express some of these in its schema DSL: CHECK constraints, partial indexes, policies, `FORCE ROW LEVEL SECURITY`, `set_config` usage and locking queries. The project therefore pins "Prisma 7 with @prisma/adapter-pg (raw parameterized SQL for locks, row-level security, special indexes)" and "Prisma models plus hand-edited raw SQL migrations".

## Decision

1. PostgreSQL 18 is the source of truth for persistent business data. No business state is authoritative only in Redis, the object store or a queue.
2. Prisma 7 with `@prisma/adapter-pg` is the data-access layer and describes the schema as models.
3. Raw SQL is used wherever Prisma cannot express the requirement. Reviewed migration SQL defines CHECK constraints, partial indexes, row-level security policies, FORCE ROW LEVEL SECURITY, and table/column grants. Runtime raw SQL uses parameterized values for locking clauses, conditional updates, and set_config(name, value, true) for tenant context.
4. Migrations are generated with `prisma migrate dev --create-only`, then reviewed and edited as SQL before they are applied. The edit step is mandatory, not optional, whenever a database feature Prisma cannot express is involved.
5. Migrations run as an owner/migration role. The application connects as a **separate non-owner role** (`AGENTS.md` §7, §8).
6. Schema conventions are enforced in the database: UUID v7 identifiers, `created_at` and `updated_at` as `timestamptz`, money as `bigint` minor units plus a three-letter currency (PKR paisa in V1), `merchant_id` on every merchant-owned table, and correctness constraints (FK, unique, CHECK, justified indexes) rather than application-only validation.
7. `db push`, schema reset, drop, truncate and force-reset are not used as shortcuts, and an already-applied migration is never edited without explicit direction (`AGENTS.md` §7).

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Prisma schema alone, no raw SQL.** Rejected: it cannot express RLS policies, `FORCE ROW LEVEL SECURITY`, CHECK constraints, partial indexes or locking, all of which are required by the sources.
- **Prisma `db push` for speed.** Rejected: it produces no reviewable migration history, and reviewed SQL is the point of the workflow.
- **A different ORM or query builder with stronger raw-SQL support.** Not available: the stack is pinned. `AGENTS.md` §14 requires approval before changing it.
- **Fully hand-written migrations with no schema model.** Rejected: the pinned stack is Prisma, and the schema model is what keeps the typed client aligned with the tables.
- **Enforcing invariants only in application code.** Rejected explicitly: "constraints and checks in the database" (mentor prompt § "Database conventions"), and `AGENTS.md` §7 requires correctness constraints in the database.

## Consequences and trade-offs

**Benefits**

- The database, not a code path, is the last line of defence for stock, uniqueness and tenancy. A bug that bypasses a service still hits a constraint or a policy.
- Locking and conditional updates can be written exactly as the concurrency guarantees require, instead of being approximated through the ORM.
- Migrations are reviewable SQL, so destructive or locking changes are visible before they run.

**Costs and constraints**

- Two sources of truth for shape: the Prisma schema and the hand-edited SQL. They can drift, and nothing described in the sources detects that drift automatically (for example a schema-diff check in CI).
- Raw SQL reintroduces SQL-injection risk if any value is interpolated instead of bound. This is a standing review obligation (`AGENTS.md` §8).
- Reviewed migration SQL means migrations are slower to produce and require a human gate, which is intended but constraining.
- The split-role model means routine developer commands can fail by design: the application role cannot run DDL, and integration tests need the owner role for migrations while exercising the non-owner role for behaviour.
- Prisma features can lag the database. Anything assumed about a Prisma capability must be verified against the installed version before use (`AGENTS.md` §5).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-DB-1 | What is the verified syntax of the installed Prisma CLI for `migrate dev --create-only`, and is any flag name different in Prisma 7? | The workflow is pinned, but the exact invocation must be confirmed against the installed CLI before it is documented as a command. |
| OPEN-DB-2 | Does the installed PostgreSQL 18 build provide `uuidv7()` without an extension, and what is the verified server version? | Identity generation depends on it; the sources assert both and `AGENTS.md` §5 requires verification. |
| OPEN-DB-3 | What runs migrations in a deployed environment, and how are owner-role credentials kept out of the API and worker? | "Migrations run with an owner/migration role" is stated, but the runner and secret handling are not. |
| OPEN-DB-4 | Is there a CI check that the Prisma schema and the applied SQL agree? | Drift between the model and the database is the main risk of this workflow. |
| OPEN-SM-7 | Which history store records `Payment`, `InventoryReservation` and `Product` transitions? | PRD §6 requires actor, reason, previous state, next state and timestamp, but only `OrderStatusHistory` and `AuditLog` are named; the answer determines which tables this ADR must add. |

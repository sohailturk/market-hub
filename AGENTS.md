# AGENTS.md --- MarketHub Engineering Rules

> **Purpose:** Keep coding agents accurate, constrained, reviewable, and
> safe while building MarketHub. **Priority:** These rules apply to
> every agent working in this repository. If a task conflicts with this
> file, stop and ask the human mentor for clarification. Do not silently
> choose.

## 1. Mission and working model

MarketHub is a multi-vendor marketplace built as a modular monolith with
two runtime processes: an HTTP API and a background worker.

The coding agent is an implementation assistant, not the architect or
decision-maker.

-   Implement only the explicitly requested task and acceptance
    criteria.
-   Do not build ahead, add speculative features, or skip roadmap
    milestones.
-   Do not redesign the architecture, change the stack, or introduce
    dependencies without approval.
-   Preserve the existing project conventions. Inspect the repository
    before editing.
-   Prefer the smallest correct change over broad refactoring.
-   Explain uncertainty instead of guessing.
-   The human owns product decisions, architecture decisions, and final
    verification.

**Default interaction:** inspect → report findings and plan → wait for
approval when scope is unclear → implement the requested slice → run
checks → report exact evidence and remaining risks.

## 2. Source-of-truth hierarchy

When information conflicts, use this order:

1.  Explicit instructions in the current task from the human.
2.  This `AGENTS.md`.
3.  Accepted Architecture Decision Records in `docs/adr/`.
4.  Approved specifications and acceptance criteria in `docs/`.
5.  Existing code and tests, where they do not contradict the above.
6.  Official documentation for the exact installed dependency version.
7.  General knowledge.

Never treat guesses, generated code, blog posts, or a dependency's
latest documentation as proof of the API available in the installed
version.

If two authoritative sources conflict, **stop**. Quote the conflicting
statements and ask which one governs. Do not resolve architectural
conflicts yourself.

## 3. Anti-hallucination and verification rules

These rules are mandatory.

### 3.1 Never invent facts

Do not invent or assume:

-   package versions, APIs, CLI flags, configuration keys, environment
    variables, file paths, scripts, database columns, routes, or tool
    capabilities;
-   successful command output, test results, migrations, deployment
    state, or runtime behaviour;
-   security guarantees that have not been tested;
-   requirements that are not present in an approved specification.

Before using an unfamiliar API or option:

1.  Inspect the installed package version and current project usage.
2.  Consult official documentation matching that version.
3.  If still uncertain, label the item `UNVERIFIED` and ask before
    relying on it.

Use the phrase **`UNSURE — VERIFY:`** followed by the exact question,
official documentation page or search phrase, and a minimal command that
can confirm the installed version or behaviour.

### 3.2 Evidence before claims

-   Do not say "working", "fixed", "secure", "complete", or "tested"
    unless you have evidence.
-   Run the relevant command; do not infer success from code inspection
    alone.
-   Report the exact commands run and their exit status.
-   Include concise, relevant output or test names as evidence.
-   Distinguish clearly between `VERIFIED`, `NOT VERIFIED`, and
    `NOT RUN`.
-   If a command was not run, say why. Never fabricate output.

### 3.3 Stop on uncertainty

Stop and ask the human when:

-   requirements are ambiguous or contradictory;
-   a required version or API cannot be verified;
-   a migration could destroy or rewrite data;
-   a change affects authentication, authorization, tenant isolation,
    money, inventory, checkout, payment, or state transitions beyond the
    approved scope;
-   a proposed change alters an ADR or public contract;
-   a test fails for an unclear reason;
-   the repository state differs materially from the task assumptions.

Do not "fix forward" by making unrelated changes.

## 4. Required workflow for every task

### Phase A --- Inspect first

Before editing:

-   Read this file and any more-specific `AGENTS.md` files in the target
    directory.
-   Run `git status --short` and preserve all existing user changes.
-   Inspect relevant source files, tests, package manifests, lockfile,
    and applicable docs/ADRs.
-   Check the installed versions of the packages involved.
-   Identify the exact files likely to change.

Do not overwrite, reset, stash, delete, or reformat unrelated user work.

### Phase B --- Plan narrowly

State:

1.  What behaviour is being added or changed.
2.  Which files you expect to touch.
3.  Which existing conventions or ADRs apply.
4.  The tests/checks that will prove the change.
5.  Any uncertainty or assumption.

If the task is not sufficiently specified, ask one focused question and
wait. Do not implement based on a guessed requirement.

### Phase C --- Implement minimally

-   Make only changes required for the task.
-   Keep module boundaries intact.
-   Reuse existing utilities and patterns where appropriate.
-   Avoid unnecessary abstractions, generic frameworks, or premature
    optimization.
-   Do not silently change public API contracts, database schemas,
    package versions, or environment variables.
-   Do not add a dependency if the task can reasonably be completed with
    the existing stack.
-   Do not generate large files or rewrite whole modules when a small
    patch is sufficient.
-   Do not modify generated files manually unless the task explicitly
    requires it.

### Phase D --- Verify

Run the narrowest relevant checks first, then broader checks when
appropriate:

-   formatting and lint for changed files;
-   type-check;
-   focused unit/integration tests;
-   relevant migration validation;
-   build;
-   security or concurrency tests required by the task.

Use the actual scripts in the repository. Do not assume script names.
Inspect `package.json` first.

If a check fails:

1.  Report the exact failure.
2.  Identify one evidence-backed hypothesis.
3.  Make the smallest correction.
4.  Rerun the same failing check.
5.  Do not claim completion until it passes or the human accepts the
    limitation.

### Phase E --- Report

Finish every task with:

-   **Changed:** files and concise description.
-   **Why:** the requirement each change satisfies.
-   **Verified:** exact commands and results.
-   **Not verified / risks:** anything not proven.
-   **Migration or environment impact:** if applicable.
-   **Next decision:** only if human input is required.

Never mark a task complete merely because code was generated.

## 5. Stack and version discipline

The intended stack is:

-   Node.js 24 LTS; pnpm workspaces; Turborepo; TypeScript strict.
-   NestJS 11; Prisma 7 with `@prisma/adapter-pg`; PostgreSQL 18.
-   Redis 8; ioredis; BullMQ; Zod.
-   Next.js 16.5 App Router; React; Tailwind CSS 4.
-   Jest/Supertest/Testcontainers for API tests; Vitest/Testing Library
    for web; Playwright; k6.
-   Docker Compose profiles: `core`, `storage`, `search`,
    `observability`.
-   SeaweedFS S3 API, Mailpit, Nginx; Elasticsearch 9 added only in the
    search milestone.

These are **target choices, not proof of installed versions**. The
repository lockfile and actual installed packages determine what is
currently installed.

Before installing, upgrading, or using a package API:

-   inspect `package.json` and the lockfile;
-   inspect the installed package with `pnpm ls <package>`;
-   use official version-matched documentation;
-   do not use `latest` or floating tags without explicit approval;
-   do not upgrade transitive dependencies casually;
-   preserve the package manager and lockfile already in use.

For Docker images, verify the proposed tag with
`docker pull <image>:<tag>` before relying on it. Prefer pinned versions
or digests where the project has established that policy. Never claim a
tag exists without checking.

Do not assume a command is available. Check `node -v`, `pnpm -v`, Docker
versions, and project scripts when relevant.

## 6. Architecture boundaries

MarketHub is a **modular monolith**, not a collection of microservices.

-   Runtime processes: API and worker.
-   Modules: identity, merchants, catalog, files, inventory, cart,
    checkout, orders, payments, notifications, search, admin, platform.
-   A module may use another module only through its exported
    service/interface.
-   Do not import another module's private repository, model internals,
    or implementation details.
-   Do not introduce network calls between modules that run in the same
    process.
-   Keep controllers thin; put business rules in application/domain
    services and persistence in repositories/adapters according to
    existing project conventions.
-   Use explicit dependency injection. Do not add a DI container.
-   Keep external providers behind ports: `StoragePort`, `PaymentPort`,
    `MailPort`, and `SearchPort`.
-   PostgreSQL full-text search is the fallback; Elasticsearch is
    introduced only in its planned milestone.
-   Only the checkout module coordinates cart, inventory, reservations,
    and order creation in one transaction.

Do not create additional services, queues, caches, adapters, or
abstractions unless the current milestone/task calls for them.

## 7. Database and migration safety

PostgreSQL is the source of truth for persistent business data.

### Required conventions

-   UUID v7 identifiers, using PostgreSQL `uuidv7()` where supported by
    the verified server version and migration design.
-   `created_at` and `updated_at` use `timestamptz`.
-   Money uses integer minor units (`amount_minor`/`amountMinor`) plus a
    three-letter currency. Pakistan's initial currency is PKR; store
    paisa, not floating-point rupees.
-   Every merchant-owned table includes `merchant_id`.
-   Put correctness constraints in the database, not only in application
    validation.
-   Use foreign keys, unique constraints, CHECK constraints, and
    justified indexes.
-   Prisma models describe the schema; hand-edited SQL migrations are
    used for database features Prisma cannot express.
-   Use the repository's verified Prisma workflow. The intended workflow
    is `prisma migrate dev --create-only`, then review/edit the
    generated SQL before applying it. Verify the installed Prisma CLI
    and exact command syntax first.
-   Migrations run with an owner/migration role. The application
    connects with a separate non-owner role.
-   Every RLS-protected table must have row-level security enabled and
    `FORCE ROW LEVEL SECURITY`.
-   Tenant context must be transaction-local, set using verified
    parameterized SQL equivalent to `set_config(name, value, true)`.

### Migration rules

Before creating or changing a migration:

1.  Inspect the current schema and migration history.
2.  Identify data-loss, locking, backfill, and deployment risks.
3.  Make the migration as backward-compatible as practical.
4.  Never edit an already-applied migration unless the human explicitly
    directs it.
5.  Never run destructive commands against a database without explicit
    approval and a confirmed target.
6.  Do not use `db push`, schema reset, drop, truncate, or force-reset
    as a shortcut.
7.  Test migrations against a disposable database where possible.
8.  Report whether the migration is additive, destructive, or requires a
    backfill.

Do not assume Prisma supports a PostgreSQL feature in the schema DSL.
Verify it; use reviewed SQL where needed.

## 8. Security and tenant isolation

Security is a correctness requirement, not a later polish task.

-   Treat all client input as untrusted.
-   Validate request input at boundaries using the project's approved
    Zod/NestJS integration.
-   Never trust client-supplied price, subtotal, stock, commission,
    role, merchant ownership, order status, or payment status.
-   Derive identity and permissions from verified server-side
    authentication and database records.
-   Use parameterized SQL. Never interpolate user-controlled values into
    SQL strings.
-   Do not log passwords, access tokens, refresh tokens, cookies,
    secrets, payment credentials, or sensitive personal data.
-   Do not commit `.env` files, credentials, private keys, or real
    customer data.
-   Keep secrets in environment/configuration systems; validate required
    configuration at startup.
-   Use secure, httpOnly, SameSite=Lax cookies and Secure in production,
    as specified by the approved auth design.
-   Apply Origin checks to state-changing requests as specified.
-   Use least-privilege database roles.

### Tenant isolation

-   Every merchant-owned record must be scoped by `merchant_id`.
-   Application authorization checks and PostgreSQL RLS are both
    required; neither replaces the other.
-   RLS policies must use transaction-local tenant context and must be
    tested using the actual non-owner application role.
-   `FORCE ROW LEVEL SECURITY` is required for each RLS-protected table.
-   Never trust a `merchant_id` supplied by a browser or API caller as
    authorization.
-   Add negative tests proving Merchant A cannot read or modify Merchant
    B's data.
-   Do not disable RLS to make tests or development easier.
-   Any query that touches merchant-owned data must be reviewed for
    tenant scope.
-   `Category` is platform-wide catalogue data and is Admin-managed. It
    has no `merchant_id`. `archived_at IS NULL` means the category is
    active; `archived_at IS NOT NULL` means it is archived. Only Admins
    can create, edit, archive or delete categories. Merchant Owners, and
    any merchant user with product-edit permission, may select existing
    active categories for their products, subject to that permission.
    Merchant Staff cannot edit products or assign categories. No merchant
    role may create, edit, archive or delete categories. Archived
    categories cannot be selected for new products or new category
    assignments; existing product-category relationships are retained,
    and archiving must not delete or detach them. Deletion of a category
    referenced by products, child categories or other records remains
    OPEN-CAT-2.

## 9. Money, inventory, checkout, and payments

These areas are high-risk. Do not make changes to them without explicit
task scope and focused tests.

### Money

-   Store amounts as integer minor units and currency.
-   Never use JavaScript floating-point arithmetic for money.
-   Recompute totals on the server from current authoritative records.
-   Persist order item prices, product titles, SKUs, options, and other
    required order details as immutable snapshots.
-   Commission is calculated from the approved merchant commission basis
    points and the merchant-order subtotal at order time.
-   Never accept a final total or commission from the client.

### Inventory

-   Available quantity is `on_hand - reserved`.
-   Enforce `on_hand >= reserved` and `reserved >= 0` in PostgreSQL.
-   Stock must never become negative.
-   Use atomic conditional updates and row locks for competing stock
    operations.
-   Lock multiple variants in a deterministic, fixed order to reduce
    deadlocks.
-   A reservation holds stock for 15 minutes unless an approved ADR
    changes this.
-   Reservation transitions are only `HELD` → `COMMITTED`, `RELEASED`,
    or `EXPIRED`.
-   Stock movements are append-only and must explain every stock change.
-   Never decrement stock based only on a prior read.

### Checkout

The approved checkout design is:

1.  Require an `Idempotency-Key`.
2.  Open one database transaction and claim the key.
3.  Lock variant rows in a fixed order.
4.  Recheck product, variant, merchant status, price, and availability
    inside the transaction.
5.  Reserve stock with a conditional database update; zero updated rows
    means insufficient stock and the transaction must roll back.
6.  Insert order, merchant orders, immutable item snapshots,
    reservations, pending payment, and outbox event.
7.  Clear the cart and commit.
8.  Only after commit, call the payment provider.

Do not call an external payment provider while holding the checkout
database transaction open.

### Payments and webhooks

-   Verify webhook signature and timestamp before processing.
-   Deduplicate provider events with a database uniqueness constraint.
-   Process payment state changes transactionally and idempotently.
-   Lock the payment row and ignore already-final states.
-   A duplicate webhook must not create a second payment effect.
-   A late successful payment for an expired order has two branches.
    The refund-required branch is documented: if stock cannot be
    re-reserved, the payment becomes `REFUND_REQUIRED`. The
    re-reservation-success branch is blocked by OPEN-SM-4: `EXPIRED` →
    `PAID` is not an approved Order transition. Do not implement that
    branch, create fresh reservations for an expired order, or mark such
    an order `PAID` until an approved decision resolves OPEN-SM-4.
-   Never mark an order paid merely because the browser reports success.
-   Never invent provider behaviour; the initial provider is a fake
    adapter with an explicitly tested contract.

## 10. State machines and auditability

Only legal transitions are allowed. Every state transition must be
validated server-side and recorded in the relevant history/audit
mechanism.

Approved transitions:

-   Order: `PENDING_PAYMENT` → `PAID`, `EXPIRED`, `CANCELLED`, or
    `PAYMENT_FAILED`; `PAID` → `COMPLETED`; `PAID` → `CANCELLED` only
    while no merchant order has shipped.
-   MerchantOrder: `PENDING` → `ACCEPTED` → `PACKED` → `SHIPPED` →
    `DELIVERED`; `PENDING` or `ACCEPTED` → `CANCELLED`.
-   Payment: `PENDING` → `SUCCEEDED`, `FAILED`, or `REFUND_REQUIRED`;
    final states do not change.
-   Reservation: `HELD` → `COMMITTED`, `RELEASED`, or `EXPIRED`.
-   Merchant: `PENDING` → `APPROVED` or `REJECTED`; `APPROVED` and
    `SUSPENDED` may switch both ways.
-   Product: `DRAFT` → `ACTIVE`; `ACTIVE` and `ARCHIVED` may switch both
    ways.

Do not add transitions or bypass these rules without an approved
specification/ADR. Reject illegal transitions with a clear domain error.
Record actor, reason, previous state, next state, and timestamp where
the schema requires them.

## 11. Async jobs, outbox, and reliability

-   Use a transactional outbox for events that must not be lost after a
    database commit.
-   The outbox row is written in the same transaction as the business
    change.
-   The relay must safely claim work, tolerate multiple workers, retry
    transient failures, and expose failed/dead-lettered work for
    inspection and replay.
-   BullMQ jobs must be idempotent; retries must not duplicate business
    effects.
-   Use `FOR UPDATE SKIP LOCKED` only with a verified query and
    transaction design.
-   Do not assume "exactly once" delivery from a queue. Design for
    at-least-once delivery plus idempotent processing.
-   Do not silently swallow errors or mark failed jobs successful.
-   A stopped worker must not lose committed work; demonstrate recovery
    with tests.

## 12. API and web conventions

-   REST API prefix: `/api/v1`.
-   API and web share one origin through Nginx: web at `/`, API at
    `/api`.
-   Generate OpenAPI from the actual API definitions.
-   Use cursor pagination with `items` and `nextCursor`.
-   Use RFC 9457 problem details for errors, including a request ID.
-   Checkout requires an `Idempotency-Key`.
-   Keep contracts in `packages/contracts` where that is the approved
    shared boundary.
-   Do not duplicate server state in Zustand. Use TanStack Query for
    server data and Zustand only for small client UI state.
-   Use URL state with nuqs only where the feature requires
    shareable/bookmarkable state.
-   Do not expose secrets or internal stack traces in API errors.
-   Keep API and browser validation aligned, but always validate again
    on the server.

Do not invent endpoint names, response shapes, status codes, or error
codes. Follow approved API specs and tests; if none exist, ask the human
to define them before implementing a public contract.

## 13. Testing requirements

Tests must prove behaviour, not merely exercise lines of code.

For high-risk behaviour, include negative and failure-path tests.

Required end-state demonstrations:

1.  Two customers compete for one unit: exactly one successful
    order/reservation.
2.  Double-submit checkout: one order and one payment for the same
    idempotency scope/key.
3.  Replayed webhook: no duplicate payment effect.
4.  Merchant A cannot read or modify Merchant B's data.
5.  An order retains its original price after the product price changes.
6.  Search continues through PostgreSQL fallback when Elasticsearch is
    unavailable.
7.  Work committed while the worker is stopped is processed after
    restart without duplicate business effects.

Additional expectations:

-   Test illegal state transitions.
-   Test expired reservations and late payment success.
-   Test malformed, unauthorized, and cross-tenant requests.
-   Test database constraints directly where appropriate.
-   Use Testcontainers or a disposable database for integration tests
    where the repository supports it.
-   Avoid mocks for behaviour that depends on PostgreSQL locks,
    constraints, RLS, or transaction semantics.
-   Do not weaken, skip, or delete a failing test just to get a green
    build. Explain the failure and ask before changing expected
    behaviour.

## 14. Dependencies, generated code, and tooling

-   Ask before adding, removing, or upgrading dependencies.
-   Do not change Node, pnpm, TypeScript, Prisma, NestJS, Next.js,
    PostgreSQL, Redis, or Docker versions without approval.
-   Do not edit `pnpm-lock.yaml` by hand.
-   Do not run broad automated codemods or format the entire repository
    unless requested.
-   Do not create duplicate config files or competing lint/test setups.
-   Generated clients and artifacts must be produced by their official
    project commands.
-   Do not edit generated Prisma client code or generated API clients
    manually.
-   Do not add a package because it is fashionable or because an example
    uses it.

## 15. Documentation and decision records

-   M0 is documentation-only: PRD, user stories and acceptance criteria,
    ERD, state machines, ADRs, and the approved M0 risk register
    (`docs/risks.md`). Do not create application code during M0.
-   `docs/open-questions.md` is the open-question register;
    `docs/risks.md` is the approved M0 risk register. Neither is an
    architectural decision source, and neither overrides an accepted ADR
    or approved product requirement. Do not implement from an open item.
    The risk register records residual risks and existing controls;
    likelihood, severity and owner remain `Unassessed` until a human
    assesses them.
-   Keep docs aligned with implementation, but do not silently rewrite
    approved requirements to match code.
-   Architectural changes require an ADR describing context, decision,
    alternatives, consequences, and migration implications.
-   Mark unresolved decisions explicitly as `OPEN`; do not present them
    as settled.
-   Distinguish facts, decisions, assumptions, and questions.
-   When a decision is made, record who approved it and where
    appropriate.

## 16. Git and change hygiene

-   Never run `git reset --hard`, `git clean -fd`, force-push, or
    destructive history commands.
-   Never commit, tag, push, or open a pull request unless explicitly
    asked.
-   Do not stage unrelated files.
-   Do not discard human edits.
-   Keep changes focused and reviewable.
-   Before finishing, report `git status --short` and the changed-file
    list.
-   The human mentor decides when a verified step is committed and
    tagged.

## 17. Roadmap guardrail

Follow the approved milestone order. Do not start a later milestone just
because its code seems useful.

-   M0: Discovery documents only.
-   M1: Walking skeleton.
-   M2: Identity.
-   M3: Merchants and tenancy.
-   M4: Catalog.
-   M5: Files.
-   M6: Inventory and cart.
-   M7: Checkout.
-   M8: Payments and webhooks.
-   M9: Async backbone.
-   M10: Fulfilment and admin.
-   M11: Search and caching.
-   M12: Quality.
-   M13: Observability and hardening.
-   M14: Ship.

A task must identify its milestone and the specific step being
implemented. If it does not, ask the human mentor. Do not skip
prerequisites.

## 18. Completion checklist

Before reporting a task as complete, confirm:

-   [ ] The task and acceptance criteria were explicit.
-   [ ] Existing work was inspected and preserved.
-   [ ] Relevant ADRs and local instructions were followed.
-   [ ] Installed versions and API shapes were verified.
-   [ ] Only in-scope files were changed.
-   [ ] Security, tenant isolation, and data integrity were considered.
-   [ ] Relevant tests/checks were run and their real results recorded.
-   [ ] No test was weakened or removed to hide a failure.
-   [ ] Migrations and environment impacts were explained.
-   [ ] `git status --short` was checked.
-   [ ] Remaining uncertainty and unverified behaviour were disclosed.

**Final rule:** A plausible implementation is not a verified
implementation. When evidence is missing, say so and stop.

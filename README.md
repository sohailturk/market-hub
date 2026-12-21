# MarketHub

A multi-vendor marketplace built as a **modular monolith** with two runtime processes: an HTTP **API** and a background **worker**. Independent shops sell in one storefront; a customer can buy from several shops in a single cart and pay once, while each shop only sees and fulfils its own part of the order. Every merchant-owned row is isolated in PostgreSQL with **Row-Level Security (RLS)** on top of application-level authorization.

> This README documents the repository as it currently exists (M0–M14 implemented). Architecture rules live in [`AGENTS.md`](./AGENTS.md); decisions live in [`docs/adr/`](./docs/adr). Where code and prose differ, this README calls it out in [Known gaps & important notes](#known-gaps--important-notes).

---

## Table of contents

1. [What MarketHub does](#what-markethub-does)
2. [Tech stack](#tech-stack)
3. [Repository layout](#repository-layout)
4. [Architecture overview](#architecture-overview)
5. [Getting started](#getting-started)
6. [Environment variables](#environment-variables)
7. [How the application works](#how-the-application-works)
   - [Request pipeline](#request-pipeline)
   - [Identity, sessions & auth](#identity-sessions--auth)
   - [Merchants, members & tenant isolation](#merchants-members--tenant-isolation)
   - [Catalog & search](#catalog--search)
   - [File & image uploads](#file--image-uploads)
   - [Inventory](#inventory)
   - [Cart](#cart)
   - [Checkout](#checkout)
   - [Payments & webhooks](#payments--webhooks)
   - [Orders, fulfilment & admin](#orders-fulfilment--admin)
   - [Notifications & mail](#notifications--mail)
   - [Transactional outbox & worker](#transactional-outbox--worker)
8. [Database schema & migrations](#database-schema--migrations)
9. [API reference](#api-reference)
10. [Web application](#web-application)
11. [Observability](#observability)
12. [Testing & CI](#testing--ci)
13. [Production & deployment](#production--deployment)
14. [Documentation index](#documentation-index)
15. [Known gaps & important notes](#known-gaps--important-notes)
16. [Troubleshooting](#troubleshooting)
17. [Contributing guardrails](#contributing-guardrails)

---

## What MarketHub does

- **One storefront, many shops.** Guests browse and keep a cart; logging in merges the guest cart into the user's cart. Customers check out across merchants in a single order and pay once.
- **Server-authoritative money and stock.** Prices, totals, commission, stock and statuses are derived on the server; clients only send IDs and quantities. Money is stored as integer minor units (paisa) plus a three-letter currency (`PKR`).
- **Never sell the same unit twice.** Checkout runs in one transaction with a required `Idempotency-Key`, locks variants in a deterministic order, and reserves stock with conditional updates. A reservation holds stock for **15 minutes** and moves only `HELD → COMMITTED | RELEASED | EXPIRED`.
- **Never lose a committed order.** Order creation writes a transactional `OutboxEvent` in the same transaction. A worker relay publishes events to BullMQ queues for emails, in-app notifications, order lifecycle work and reservation expiry, with retries and dead-lettering.
- **Tenant isolation in the database.** The runtime connects as a least-privilege non-owner role (`markethub_app`); migrations use the owner role (`markethub_owner`). RLS is enabled and `FORCE`d on merchant-owned tables, using transaction-local settings (`set_config(..., true)`).
- **Fake payment provider contract.** V1 integrates a deterministic fake provider behind `PaymentPort`: checkout records a `PENDING` payment, calls the provider only **after** commit, and payment outcomes arrive as signed, timestamped, deduplicated webhooks.
- **Operable by design.** Structured logs with request IDs, RFC 9457 problem-details errors, cursor pagination, Prometheus metrics, optional OpenTelemetry tracing, health/readiness endpoints, hardened production images and a Grafana checkout dashboard.

---

## Tech stack

| Layer | Technology (declared version in repo) |
|---|---|
| Runtime | Node.js **24 LTS** (`>=24 <25`), pnpm workspaces (**pnpm 12.29.0**), Turborepo |
| Language | TypeScript strict (`~5.9.3`) |
| API | NestJS 11 (`@nestjs/common` 11.2.x), Zod 4 (`zod` 4.6.7), `nestjs-pino`, `nestjs-cls`, `nestjs/terminus` |
| Database | PostgreSQL 18 (`postgres:18`), Prisma 7.10.1 with `@prisma/adapter-pg`, hand-reviewed SQL migrations |
| Cache / queues | Redis 8, BullMQ 5 (`bullmq` 5.12.x), `ioredis` 6 |
| Auth | Argon2id (`argon2` 0.45.3), JWT access/refresh cookies (`@nestjs/jwt` 11.0.2), opaque rotating refresh tokens, `rate-limiter-flexible` |
| Files | S3-compatible storage (SeaweedFS 3.85 locally), `@aws-sdk/client-s3`, `sharp` 0.35 for image variants, `file-type` |
| Mail | `nodemailer` 10.6.7 via `MailPort`, Mailpit locally |
| Web | Next.js **16.5.1** App Router, React 19.3.1, Tailwind CSS 4.3.3, TanStack Query 5, Zustand 5, react-hook-form + Zod 4, Sonner |
| Web tests | Vitest 2.1 + Testing Library + jsdom, Playwright 1.66 |
| API tests | Jest 30 + `ts-jest` + Supertest |
| Observability | `prom-client` metrics, OpenTelemetry Node SDK → OTLP/HTTP → OpenTelemetry Collector, Prometheus 2.54, Grafana 11.2 |
| Edge | Nginx 1.27 (single origin: web at `/`, API at `/api`) |
| Load testing | k6 (`load-tests/checkout-load-test.js`) |

> Versions above are the declared/installed versions in `package.json`/`pnpm-lock.yaml` at the time of writing. The lockfile is the source of truth.

---

## Repository layout

```text
markethub/
├── apps/
│   ├── api/                 NestJS REST API (port 3001)
│   │   ├── prisma/          schema.prisma + 13 SQL migrations
│   │   ├── src/             modules: identity, merchants, catalog, files,
│   │   │                    inventory, cart, checkout, payments, outbox,
│   │   │                    admin, notifications, mail, health, diagnostics,
│   │   │                    observability, platform, common
│   │   ├── test/            Jest + Supertest integration specs
│   │   └── prisma.config.ts loads root .env, uses MIGRATE_DATABASE_URL first
│   ├── worker/              BullMQ + outbox worker process (no HTTP API; metrics on 9464)
│   │   ├── prisma/          schema copy used for the worker's generated client
│   │   └── src/             outbox relay, queues/, system context, mail, observability
│   └── web/                 Next.js 16 App Router frontend (port 3000)
│       ├── app/             route groups: (storefront), (auth), (customer),
│       │                    (account), merchant/, admin/
│       ├── components/      ui/ primitives + features/ (cart, catalog, checkout, …)
│       ├── lib/             api clients, query hooks, formatters, status styles
│       ├── stores/          Zustand: guest token, UI state
│       ├── tests/           Vitest unit/component tests
│       └── e2e/             Playwright specs
├── packages/
│   ├── config/              Shared env schema (Zod) + loadEnvFile()/loadConfig()
│   └── contracts/           Shared Zod request/response contracts used by API & web
├── infra/
│   ├── docker-compose.yml   Core/storage/search/observability profiles
│   ├── docker-compose.prod.yml Production overlay (fail-closed secrets)
│   ├── Dockerfile.api|worker|web   Multi-stage, non-root production images
│   ├── nginx/               nginx.conf (dev) and nginx.prod.conf (prod)
│   ├── postgres/            init-app-role.sql (creates markethub_app role)
│   └── observability/       Prometheus, OTel collector, Grafana provisioning + dashboard
├── docs/                    PRD, ERD, user stories, state machines, ADRs, runbooks, risks, open questions
├── load-tests/              k6 checkout load test + report template
├── .github/workflows/ci.yml CI: lint, typecheck, build, tests, e2e, image builds
├── AGENTS.md                Engineering rules (mandatory for contributors/agents)
├── .env.example             Environment template
└── turbo.json, pnpm-workspace.yaml, package.json
```

---

## Architecture overview

MarketHub is **one deployable application** split into two processes that share a codebase, database, Redis and configuration schema:

```mermaid
flowchart LR
  B[Browser] -->|HTTP :18080| N[Nginx single origin]
  N -->|/| W[Next.js web :3000]
  N -->|/api/*| A[NestJS API :3001]
  A -->|Prisma as markethub_app| PG[(PostgreSQL 18<br/>RLS + FORCE RLS)]
  A -->|rate limits, Redis health| R[(Redis 8)]
  A -->|presigned POST / object reads| S[(SeaweedFS S3 API :8888)]
  A -->|SMTP| M[Mailpit :1025]
  W -->|/api/v1 server-side with cookies| A
  A -->|outbox rows written in same tx| PG
  WK[Worker process] -->|claim & poll outbox| PG
  WK -->|BullMQ queues| R
  WK -->|SMTP email jobs| M
  A -->|OTLP traces if OTEL_ENABLED| C[OTel Collector :4318]
  WK -->|OTLP traces| C
  W -->|OTLP traces| C
  P[Prometheus :9090] -->|/metrics API :3001 & worker :9464| A
  P --> WK
  G[Grafana :3002] --> P
```

Key architectural rules (see [`AGENTS.md`](./AGENTS.md) and ADRs):

- **Modular monolith.** Runtime modules communicate through exported services/ports, never by importing another module's private internals. There are no internal network calls between modules.
- **External providers sit behind ports:**
  - `StoragePort` → `S3StorageAdapter` (`apps/api/src/files/storage.port.ts`, `s3-storage.adapter.ts`)
  - `PaymentPort` → `FakePaymentAdapter` (`apps/api/src/payments/payment.port.ts`, `fake-payment.adapter.ts`)
  - `MailPort` → `SmtpMailAdapter` (API `apps/api/src/mail/`, worker `apps/worker/src/mail/`)
- **Only checkout coordinates cart, inventory, reservations, order creation, payments and outbox** in a single transaction.
- **Two database roles:** `markethub_owner` runs migrations (bypasses RLS); `markethub_app` is used at runtime (non-owner, `NOSUPERUSER NOBYPASSRLS`, subject to RLS).
- **One origin through Nginx:** `/` → Next.js, `/api/` → API, `/api/health` → API `/health`, `/api/health/ready` → API `/health/ready`.

---

## Getting started

### Prerequisites

- **Node.js 24** (`node -v` must be v24.x) and **pnpm 12.29.0** (via Corepack: `corepack enable`)
- **Docker** with Docker Compose v2 (Postgres, Redis, Mailpit, Nginx, optional SeaweedFS/Prometheus/Grafana)
- Free ports: `5432` (Postgres), `6379` (Redis), `1025`/`8025` (Mailpit), `18080` (Nginx), `3000` (web), `3001` (API), optional `8888`/`9333` (SeaweedFS), `9090` (Prometheus), `3002` (Grafana), `4317`/`4318` (OTel), `9464` (worker metrics)

### 1. Install dependencies

```bash
pnpm install
```

> Workspace packages `@markethub/config` and `@markethub/contracts` compile to `dist/`. Build them once (Turborepo `build`/`typecheck`/`test` tasks depend on `^build`, but `pnpm dev` does not):
>
> ```bash
> pnpm --filter @markethub/config build
> pnpm --filter @markethub/contracts build
> ```

### 2. Configure environment

```bash
cp .env.example .env
```

The defaults in `.env.example` work with the Docker Compose dev services. `.env` is git-ignored. How env loading works:

- `@markethub/config` exports `loadEnvFile()`, which walks up from the process's working directory to the nearest `.env` and calls Node 24's `process.loadEnvFile()`.
- The API (`apps/api/src/main.ts`), worker (`apps/worker/src/main.ts`) and Prisma config (`apps/api/prisma.config.ts`) call `loadEnvFile()` explicitly.
- **Real process environment variables always win** over `.env` (Node's `loadEnvFile` does not overwrite existing variables), and a missing `.env` is a no-op (production containers rely on injected env).
- `loadConfig()` validates env with Zod (`AppConfigSchema`). In `NODE_ENV=production`, dev-default secrets are rejected and required secrets must be set.

### 3. Start local infrastructure

```bash
# Core: Postgres, Redis, Mailpit, Nginx (dev)
docker compose -f infra/docker-compose.yml --profile core up -d

# Add S3 storage for image uploads (SeaweedFS)
docker compose -f infra/docker-compose.yml --profile core --profile storage up -d

# Add observability stack (Prometheus, OTel collector, Grafana)
docker compose -f infra/docker-compose.yml --profile core --profile observability up -d
```

Compose profiles:

| Profile | Services | Ports |
|---|---|---|
| `core` | `postgres`, `redis`, `mailpit`, `nginx`, `worker` (built container) | 5432, 6379, 1025/8025, 18080 |
| `storage` | `seaweedfs` (S3 API) | 8888 (S3, mapped to container S3 port 8333), 9333 (master); dev S3 credentials live in `infra/seaweedfs/s3.json` |
| `search` | `elasticsearch` (reserved; V1 search uses PostgreSQL, see [Known gaps](#known-gaps--important-notes)) | 9200 |
| `observability` | `prometheus`, `otel-collector`, `grafana` | 9090, 4317/4318, 3002 |

> In the base `docker-compose.yml`, the dev API and web apps run on the **host**; Nginx reaches them through `host.docker.internal:3001` and `host.docker.internal:3000`. The `worker` service in base compose runs as a container; for local host development you can also run the worker with `pnpm dev` (see below) instead of the container.

On first Postgres initialization, `infra/postgres/init-app-role.sql` creates the non-owner role `markethub_app` (password `markethub_app_dev` for local dev). If you already have a `pgdata` volume from before that file existed, create the role manually or recreate the volume.

### 4. Apply database migrations

Migrations always run as the owner via `MIGRATE_DATABASE_URL` (Prisma config falls back to `DATABASE_URL` only if `MIGRATE_DATABASE_URL` is absent). With root `.env` present:

```bash
pnpm --filter @markethub/api prisma:migrate:deploy
```

Check status:

```bash
pnpm --filter @markethub/api exec prisma migrate status
```

Never use `db push`, schema reset, or destructive shortcuts — see [Database schema & migrations](#database-schema--migrations).

### 5. Run the applications

Run everything with Turborepo:

```bash
pnpm dev
```

or run processes individually:

```bash
pnpm --filter @markethub/api dev      # NestJS watch mode, port 3001
pnpm --filter @markethub/worker dev   # ts-node worker process (needs Redis + Postgres)
pnpm --filter @markethub/web dev      # Next.js dev server, port 3000
```

### 6. Open the app

| URL | What |
|---|---|
| http://localhost:18080 | **Single origin** — storefront, cart, checkout, merchant & admin UIs |
| http://localhost:18080/api/v1/... | REST API through Nginx |
| http://localhost:18080/api/health | API liveness (no external checks) |
| http://localhost:18080/api/health/ready | API readiness (Postgres + Redis; 503 while draining/failing) |
| http://localhost:3001/metrics / http://localhost:9464/metrics | Prometheus metrics on the API / worker directly (`/api/metrics` is **not** proxied by Nginx) |
| http://localhost:8025 | Mailpit web UI (verification/reset emails) |
| http://localhost:9000 / :8888 | SeaweedFS (if `storage` profile) |
| http://localhost:9090 / :3002 | Prometheus / Grafana (`admin` / `admin` by default; if `observability` profile) |

> Access the web UI through **http://localhost:18080**, not `:3000`. The browser API client uses relative `/api/v1` paths through Nginx; direct `:3000` has no `/api` proxy.

### 7. Quick smoke test with curl

```bash
# Liveness / readiness
curl -s http://localhost:18080/api/health
curl -s http://localhost:18080/api/health/ready

# Register and log in (Origin header is required on state-changing requests)
curl -s -X POST http://localhost:18080/api/v1/auth/register \
  -H "Content-Type: application/json" -H "Origin: http://localhost:18080" \
  -d '{"fullName":"Demo User","email":"demo@example.com","password":"CorrectHorseBattery1!"}'

curl -s -c cookies.txt -X POST http://localhost:18080/api/v1/auth/login \
  -H "Content-Type: application/json" -H "Origin: http://localhost:18080" \
  -d '{"email":"demo@example.com","password":"CorrectHorseBattery1!"}'

# Guest cart flow
TOKEN=$(curl -s -X POST http://localhost:18080/api/v1/cart/guest-token | sed -E 's/.*"guestToken":"([^"]+)".*/\1/')
curl -s http://localhost:18080/api/v1/cart -H "X-Guest-Token: $TOKEN"
```

### Useful root scripts

From `package.json` (all run via Turborepo):

| Command | Purpose |
|---|---|
| `pnpm dev` | Run all `dev` scripts |
| `pnpm build` | Build all packages/apps in dependency order |
| `pnpm lint` | ESLint across workspaces |
| `pnpm typecheck` | TypeScript checks (depends on `^build`) |
| `pnpm test` | All unit/integration tests |
| `pnpm --filter @markethub/web test:e2e` | Playwright e2e (requires stack running at `http://localhost:18080`) |

---

## Environment variables

Defined and validated in [`packages/config/src/index.ts`](./packages/config/src/index.ts); template in [`.env.example`](./.env.example).

| Variable | Required | Default | Used by | Notes |
|---|---|---|---|---|
| `NODE_ENV` | no | `development` | API, worker | `development \| test \| production` |
| `PORT` | no | `3001` | API | HTTP listen port |
| `LOG_LEVEL` | no | `info` | API, worker | `fatal\|error\|warn\|info\|debug\|trace\|silent` |
| `APP_ORIGIN` | no (prod must override) | `http://localhost:18080` | API | Approved browser origin for the Origin check |
| `DATABASE_URL` | production | – | API, worker | Runtime connection; must use non-owner `markethub_app` |
| `MIGRATE_DATABASE_URL` | prod deploy | – | Prisma CLI | Owner connection used by migrations |
| `REDIS_URL` | production | – | API, worker | Rate limits, health, BullMQ |
| `ACCESS_TOKEN_SECRET` | production | dev secret | API | ≥32 chars, JWT HMAC secret |
| `REFRESH_TOKEN_SECRET` | production | dev secret | API | ≥32 chars, JWT HMAC secret |
| `PAYMENT_WEBHOOK_SECRET` | production | dev secret | API | ≥32 chars, webhook HMAC secret |
| `PAYMENT_PROVIDER` | no | `FAKE` | API | Provider identifier stored on rows (V1 uses `FAKE`) |
| `MAIL_HOST` | no | `localhost` | API, worker | SMTP host (Mailpit locally) |
| `MAIL_PORT` | no | `1025` | API, worker | SMTP port |
| `MAIL_FROM` | no | `MarketHub <no-reply@markethub.local>` | API, worker | Sender header |
| `S3_ENDPOINT` | no | `http://localhost:8888` | API | SeaweedFS/S3 endpoint |
| `S3_REGION` | no | `us-east-1` | API | Signing region |
| `S3_BUCKET` | no | `markethub` | API | Bucket name |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | production | `minioadmin` / `minioadmin` | API | Dev-defaults rejected in production |
| `S3_FORCE_PATH_STYLE` | no | `true` | API | SeaweedFS requires path-style |
| `S3_PUBLIC_URL` | no | – | API | Optional base URL for direct object GETs; otherwise presigned GET URLs (900 s) |
| `OTEL_ENABLED` | no | `false` | API, worker, web | Opt-in tracing; web requires the literal string `true` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | no | `http://localhost:4318` | API, worker, web | Base URL; traces POSTed to `<url>/v1/traces` |
| `OTEL_SERVICE_NAME` | no | `markethub-api` / `markethub-worker` / `markethub-web` | API, worker, web | Override service name |
| `METRICS_PORT` | no | `9464` | Worker | Scrape-only HTTP server (`/metrics`, `/health`) |
| `NEXT_PUBLIC_API_ORIGIN` / `API_ORIGIN` | no | `http://localhost:18080` | Web (server components) | Origin used by `serverApiRequest` |
| `NEXT_PUBLIC_GRAFANA_URL` | no | `http://localhost:3002` | Web | Links on `/admin/observability` |
| `NEXT_PUBLIC_PROMETHEUS_URL` | no | `http://localhost:9090` | Web | Links on `/admin/observability` |
| `GRAFANA_ADMIN_PASSWORD` | no | `admin` | Compose/Grafana | Observability profile only |

Production-specific checks in `AppConfigSchema`:

- Requires non-empty `DATABASE_URL` and `REDIS_URL`.
- Rejects dev defaults for `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and the default `APP_ORIGIN` (`http://localhost:18080`).

---

## How the application works

### Request pipeline

API bootstrap is in [`apps/api/src/main.ts`](./apps/api/src/main.ts):

1. **Load env & validate config** via `loadEnvFile()` and `loadConfig()`. Bad config exits with a clear message before the server starts.
2. **Start tracing** (if enabled) before Nest loads modules so auto-instrumentation can patch HTTP/pg/Redis.
3. **Create Nest app** with `rawBody: true` (needed for webhook HMAC over exact bytes) and `nestjs-pino` logging.
4. **Global prefix `api/v1`**, excluding `GET /health`, `GET /health/ready`, `GET /metrics`, and non-production-style diagnostics `GET /__diag/not-found`, `GET /__diag/boom`, `GET /__diag/slow`.
5. **Body-size fast path**: rejects `Content-Length > 1 MB` with `413`, duplicate/conflicting `Content-Length` with `400`.
6. **Graceful shutdown**: on `SIGTERM`/`SIGINT`, marks draining (readiness flips to down), waits for in-flight requests tracked by `ShutdownService`, closes the app, flushes tracing, exits; hard force-exit after 25 s.
7. **Cross-cutting behaviour**:
   - **Request IDs**: `x-request-id` header is reused if present, otherwise a UUID is generated (CLS + pino + problem details + error logs).
   - **Structured logs**: pino JSON in non-dev, `pino-pretty` single-line in dev; authorization, cookie and set-cookie headers are redacted.
   - **Errors**: `ProblemDetailsFilter` converts all exceptions into RFC 9457 problem details (`type`, `title`, `status`, `detail`, `instance`, `requestId`; Zod validation failures add field `errors`). Internal stack traces are never exposed. Health-check failures pass through Terminus payloads.
   - **Validation**: controllers use `ZodValidationPipe` with schemas from `@markethub/contracts`; all input is untrusted.
   - **Auth guard**: a global access-token guard reads the `mh_access` cookie, verifies the short-lived JWT, and sets `CurrentUser` (`userId`, `platformRole`, etc.); `@Public()` opts routes out.
   - **CSRF/Origin check**: state-changing browser requests must carry the approved `APP_ORIGIN` (webhook route is exempt because providers are not browsers and are authenticated by HMAC).
   - **Method/route-specific permissions** (`@Public()`, roles) are enforced in controllers/services; merchant ownership is always checked against `MerchantMember` rows and RLS.

Web app request handling is described in [Web application](#web-application).

### Identity, sessions & auth

Source: [`apps/api/src/identity/`](./apps/api/src/identity).

- **Passwords** hashed with Argon2id (`password.service.ts`).
- **Access token** is a JWT in the `mh_access` httpOnly cookie with **10-minute** lifetime.
- **Refresh token** is an opaque 256-bit token in the `mh_refresh` httpOnly cookie, stored only as an unsalted SHA-256 hex digest (`RefreshToken.tokenHash`).
- **Refresh flow**: `POST /api/v1/auth/refresh` rotates the refresh token in a transaction. Reusing an already-rotated token is detected as reuse: the session family is revoked and an `AuditLog` entry `REFRESH_TOKEN_REUSE_DETECTED` is written. Sessions have a **30-day absolute** limit; refresh tokens live **7 days**.
- **Cookies** are `httpOnly`, `SameSite=Lax`, and `Secure` in production (per ADR-0004 and shared cookie helpers in `common/http/cookies.ts`). Browser JS never reads tokens.
- **Registration** returns `201 { user }`; it does not log the user in.
- **Email verification**: single-use opaque token emailed via `MailPort`; `POST /auth/verify-email/request` sends one, `POST /auth/verify-email` consumes it. Token TTL is **24 hours**.
- **Password reset**: `POST /auth/password/forgot` emails a single-use link if the account exists (always same response), `POST /auth/password/reset` consumes it. Token TTL is **1 hour**.
- **Logout**: revokes the refresh token family and clears cookies.
- **Rate limiting** (`rate-limit.service.ts`, `rate-limiter-flexible`): uses Redis-backed limits when `REDIS_URL` is configured and falls back to in-memory otherwise. Limits include login failures per account (5 / 15 min) and per IP (30 / 15 min), verification/reset requests per account and IP, and webhook requests per IP/size.
- **Audit log**: security-relevant actions write `AuditLog` rows (actor, action, entity, IP, request ID). The table is append-only via a database trigger.

### Merchants, members & tenant isolation

Source: [`apps/api/src/merchants/`](./apps/api/src/merchants), ADR-0003, migrations.

- **Merchant lifecycle**: `PENDING → APPROVED | REJECTED`; `APPROVED ↔ SUSPENDED`. Decisions are recorded in `AuditLog`. Only Admins review merchants.
- **Members**: a merchant has `OWNER` and `STAFF` memberships (`MerchantMember`, unique `(merchant_id, user_id)`). Owner manages products/members; Staff has fulfilment access only. Platform `ADMIN` users can review/manage merchants.
- **Merchant application**: any signed-in user can apply via `POST /merchants`; `GET /merchants/me` returns the caller's shops; `GET /merchants` is admin-only.
- **Tenant context** (`TenantContextService`): every database operation that touches tenant data runs inside a Prisma interactive transaction with transaction-local PostgreSQL settings:
  - `withUserContext(userId, isAdmin)` — sets `app.current_user_id`, `app.is_admin`, clears `app.current_merchant_id`.
  - `withMerchantContext(userId, merchantId, isAdmin)` — also sets `app.current_merchant_id` after verifying membership.
  - `withGuestContext(guestToken)` — sets `app.current_guest_token`, clears user/merchant, `is_admin=false`.
  - `withNoTenantContext()` — all cleared (relying on public-readable RLS clauses, e.g. public catalogue reads).
- **RLS everywhere.** Latest migrations enable RLS and `FORCE ROW LEVEL SECURITY` on merchant-owned tables. Policies compare columns against transaction-local settings using `NULLIF(current_setting(..., true), '')::uuid` (or `::boolean`) so empty settings yield `NULL` instead of cast errors, and public/admin clauses allow intended access. Merchant A cannot read or modify Merchant B's rows even if an application query forgets a `WHERE merchant_id`.
- **Categories are platform-wide** (`Category` has no `merchant_id`): only Admins create/edit/archive/delete categories; merchants may assign existing **active** (`archived_at IS NULL`) categories to their products; archived categories can't be newly assigned but existing links are retained. Deleting a referenced category remains an open product question (`OPEN-CAT-2`).

### Catalog & search

Source: [`apps/api/src/catalog/`](./apps/api/src/catalog), [`packages/contracts/src/index.ts`](./packages/contracts/src/index.ts).

- **Categories**: admin CRUD + archive (`PATCH /catalog/categories/:id/archive`). Public listing is cursor-paginated (`items`, `nextCursor`).
- **Products**: `DRAFT → ACTIVE`, `ACTIVE ↔ ARCHIVED` (see `docs/state-machines.md`). Public `GET /catalog/products` returns only `ACTIVE` products of `APPROVED` merchants, with cursor pagination and filters: `category`, `merchant`, `q`, `limit`, `cursor`. `GET /catalog/products/:id` resolves a product by id (web routes use the product id/slug).
- **Variants**: `POST /catalog/products/:id/variants`, `PATCH /catalog/products/:id/variants/:variantId`. Variants hold SKU, integer minor-unit price, optional compare-at price, currency, options JSON and active flag.
- **Product images**: `POST /catalog/products/:id/images` attaches a `VALIDATED` `FileAsset` (same merchant) at a `position` with optional `altText`; `PATCH` updates position/alt text. Only Owners (or Admin) can add images, and position uniqueness is enforced.
- **Search**: `GET /catalog/products?q=...` currently uses case-insensitive `contains` matching on title, slug and description via Prisma against PostgreSQL. The Elasticsearch service exists in the `search` Compose profile and `SearchPort`/`docs/adr/0009-postgres-search-fallback.md` describe the planned abstraction, but the live catalog query is PostgreSQL-backed. See [Known gaps](#known-gaps--important-notes).

### File & image uploads

Sources: [`apps/api/src/files/`](./apps/api/src/files), [`apps/web/lib/api/files.ts`](./apps/web/lib/api/files.ts), ADR-0007.

Uploads are **direct browser → S3-compatible storage via presigned POST**, not multipart through the API. The API validates metadata up front and then verifies the actual stored bytes on completion.

#### End-to-end flow

```mermaid
sequenceDiagram
  participant U as Browser / API client
  participant A as API (FilesService)
  participant D as PostgreSQL
  participant S as S3 (SeaweedFS)
  U->>A: POST /api/v1/files/presign {merchantId, contentType, sizeBytes, fileName?}
  Note over A: Auth + merchant membership check<br/>size 1..10,000,000 bytes<br/>contentType must be one of<br/>image/png, image/jpeg, image/gif, image/webp, image/svg+xml
  A->>D: Insert FileAsset (status PENDING, bucket, objectKey, sizeBytes, createdBy)
  A->>A: Build SigV4 presigned POST policy (15 min expiry, exact key, Content-Type, content-length-range)
  A-->>U: {fileAssetId, objectKey, uploadUrl, fields, fileAsset}
  U->>S: HTTP POST multipart/form-data to uploadUrl with `fields` + file
  S-->>U: 201 Created
  U->>A: POST /api/v1/files/:id/complete (body {fileAssetId})
  Note over A: Verify membership & PENDING status<br/>Read object bytes from storage<br/>Re-check size 1..10 MB, reject executable magic bytes<br/>Sniff magic bytes / validate SVG markup<br/>Generate thumbnail 300, preview 800 with sharp
  A->>S: PutObject variants/{merchantId}/{fileAssetId}/{name}.{ext}
  A->>D: Update FileAsset -> VALIDATED, detected contentType, actual sizeBytes, variants JSON
  A-->>U: {fileAsset, variants}  (or REJECTED + 400 on validation failure)
```

#### API details

- `POST /api/v1/files/presign` (`presignUploadSchema`): authenticated; verifies membership (or `ADMIN`). Rejects `sizeBytes <= 0` or `> 10_000_000` (**10 MB max** — matches `packages/contracts`). Allowed `contentType` values: `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/svg+xml`. Creates the `FileAsset` with object key `uploads/{merchantId}/{uuid}-{safeFileName}` and status `PENDING`. Returns a SigV4 presigned POST (`uploadUrl`, `fields`) valid for **15 minutes**.
- `POST /api/v1/files/:id/complete` (body `{fileAssetId}`, must equal the path id or `403`): verifies membership, checks `PENDING`, reads the object from storage, and validates it:
  - **Size re-check** on actual bytes (1 B .. 10 MB); storage read failures and empty/oversized objects return `400` **without** marking the file `REJECTED` (the file stays `PENDING` for retry).
  - **Executable magic rejected** (MZ/PE, ELF, Mach-O/Java class, Mach-O 64) → file marked `REJECTED` in a committed transaction + `AuditLog FILE_REJECTED`, returns `400`.
  - **Magic-byte/MIME sniffing** for PNG, JPEG, GIF, WebP (RIFF + `WEBP` at offset 8), SVG (`<svg` or `<?xml` with SVG root validation). Unrecognized types are marked `REJECTED` (+ audit) and return `400`.
  - **Image variants**: for raster images (all non-SVG), `sharp` generates two variants with `fit: 'inside'`, `withoutEnlargement: true`:
    - `thumbnail`: 300×300
    - `preview`: 800×800
    Each variant is uploaded to `variants/{merchantId}/{fileAssetId}/{name}.{ext}` and recorded in `FileAsset.variants` with `objectKey`, `contentType`, actual `sizeBytes`, actual `width` and `height`. Variant generation runs **before** marking `VALIDATED`; failure marks the file `REJECTED` (+ audit) and returns `400`. SVG files are stored with empty variants.
  - Marks `FileAsset` `VALIDATED`, stores detected `contentType` and actual `sizeBytes`, writes audit `FILE_REJECTED` when rejecting.
- **All `/files` endpoints require authentication** — the controller has no `@Public()` routes, including `GET /api/v1/files/:id/url`.
- `GET /api/v1/files`: cursor-paginated list (`FileListQuery`: `cursor`, `limit` ≤ 100, `merchant`, `status`), scoped by permissions.
- `GET /api/v1/files/:id`: single file asset.
- `GET /api/v1/files/:id/url`: returns `{ url }` — the configured `S3_PUBLIC_URL` path if set, otherwise a presigned GET URL valid **15 minutes** (900 s). Used by product detail pages to display images.
- **Attaching to a product** (`POST /api/v1/catalog/products/:id/images`, body `{ fileId, position?, altText? }`): must be the same merchant, file must be `VALIDATED`; only Owner/Admin. `PATCH /api/v1/catalog/products/:id/images/:imageId` updates `position` / `altText`.
- **Web side**: `apps/web/lib/api/files.ts` wraps `presignUpload`, `completeUpload`, `listFiles`, `getFileUrl`. Product detail pages resolve each image's `fileId` via `GET /files/{fileId}/url` and render it. **There is no upload UI page/component yet** — see [Known gaps](#known-gaps--important-notes).
- **Storage adapter**: `S3StorageAdapter` builds the SigV4 POST policy manually (AWS SDK v3 installed here does not export `createPresignedPost`), uses path-style addressing, supports `uploadObject`, `getObject`, `deleteObject`. It also supports swapping `S3_ENDPOINT`/bucket/keys by configuration (port boundary).

### Inventory

Source: [`apps/api/src/inventory/`](./apps/api/src/inventory), migration `20261217000000_inventory_cart`.

- One `InventoryItem` per `(variant_id, merchant_id)` with `on_hand`, `reserved`, `low_stock_threshold`, `version`.
- **Available quantity** = `on_hand - reserved`. DB CHECK constraints enforce `on_hand >= 0`, `reserved >= 0`, `on_hand >= reserved`.
- `POST /api/v1/inventory/variants/:variantId/adjust` (merchant owner/staff with appropriate permission): adjusts stock atomically with a conditional `UPDATE ... SET on_hand = on_hand + $delta ... WHERE (on_hand + $delta) >= 0 AND (on_hand + $delta) >= reserved` returning row; zero rows → domain error (never decrement based only on a prior read). Creates an `InventoryItem` when absent (for positive delta), increments `version`, and appends an immutable `StockMovement` (`delta`, `reason`: `RECEIVE | SALE | ADJUSTMENT | CANCELLATION`, `refType`, `refId`, `actorId`). Reservation expiry appends a `delta = 0` movement with reason `EXPIRY` to explain the reserved release.
- `GET /api/v1/inventory/variants/:variantId` returns inventory + `available`; `GET .../movements` lists the append-only movement history.
- `StockMovement` is append-only: a database trigger rejects `UPDATE`/`DELETE`.
- Reservations live in `InventoryReservation` (`HELD → COMMITTED | RELEASED | EXPIRED`, `expires_at`, quantity, order/merchant/variant links).

### Cart

Source: [`apps/api/src/cart/`](./apps/api/src/cart), migration `20261217000000_inventory_cart`.

- A `Cart` is either **user-owned** (`user_id`) or **guest-owned** (`guest_token`). `CartItem` is unique per `(cart_id, variant_id)` and stores `quantity` and `price_when_added_minor` to show "price changed" notices.
- **Guest tokens are server-issued** (`POST /api/v1/cart/guest-token`, `201 {guestToken}`); tokens are UUIDs validated on use. The client sends the token in the `X-Guest-Token` header.
- Cart endpoints:
  - `GET /api/v1/cart` — public; requires either authenticated user (cookie) or `X-Guest-Token`. Returns an empty-cart shape (`id: null`, `items: []`) if none exists.
  - `POST /api/v1/cart/items` `{variantId, quantity}` — adds/increments; re-checks product/variant/merchant sellability and available stock inside a transaction; returns the item with enriched variant info. Quantity is capped at available stock.
  - `PATCH /api/v1/cart/items/:variantId` `{quantity}` — updates quantity with stock check.
  - `DELETE /api/v1/cart/items/:variantId` — removes the item.
  - `POST /api/v1/cart/merge` `{guestToken}` — authenticated; merges the guest cart into the user's cart, capping combined quantities at available stock and reporting skipped items; clears the guest cart. (Login page calls this best-effort; see gaps.)
- RLS policies scope carts by `current_user_id = '' OR user_id = ...` or guest token clause; the `Cart` and `CartItem` policies use `NULLIF(..., '')::uuid` casting to avoid invalid-uuid errors when empty settings are present.
- Cart reads enrich items with live variant price, currency, active flags and computed `availableQuantity`.

### Checkout

Source: [`apps/api/src/checkout/`](./apps/api/src/checkout/checkout.service.ts), ADR-0005/0006/0008.

`POST /api/v1/checkout` is authenticated, requires **`Idempotency-Key`** header (8–200 chars) and body `{ addressId }` only. **Never accepts prices, totals, stock or commissions from the client.**

Transaction outline (`CheckoutService.checkout`):

1. Validate customer and address ownership.
2. Open one interactive transaction and **claim the idempotency key** (`IdempotencyKey` row scoped to customer + key + `checkout`): a duplicate key with the same request replays the stored response; a conflicting reuse is rejected. Keys expire after 24 hours.
3. Load cart items and **lock variant/product/inventory rows in a deterministic order** to prevent deadlocks.
4. Re-check every item inside the transaction: product `ACTIVE`, variant active, merchant `APPROVED`, current price/currency, stock availability.
5. **Reserve stock** with conditional updates (`reserved = reserved + q WHERE on_hand - reserved >= q`); zero rows updated → insufficient stock, entire transaction rolls back (no partial order).
6. Insert:
   - `Order` (`PENDING_PAYMENT`, `expires_at`, totals computed server-side, shipping/discount 0 in V1) and order number,
   - one `MerchantOrder` per merchant with commission computed from the merchant's `commission_bps` and merchant subtotal (stored as a snapshot),
   - `OrderItem` **immutable snapshots** (product title, variant SKU, options, unit price, quantity, line total),
   - `InventoryReservation` rows (`HELD`, `expires_at` = now + 15 min),
   - one `Payment` (`PENDING`),
   - `OrderStatusHistory` entries,
   - an `OutboxEvent` of type `ORDER_PLACED` (with payload and, for checkout, serialized trace context),
   - clears the cart.
7. Commit.
8. **Only after commit**, call `PaymentPort.initiatePayment(...)` (fake deterministic provider ID derived from the idempotency key) and record `provider_payment_id` on the `PENDING` payment. Failures here are logged loudly (`OPEN-PAY-6`) but do not lose the committed order; retries with the same idempotency key return the stored order.

Orders can be read by their owner via `GET /api/v1/orders` (cursor-paginated) and `GET /api/v1/orders/:id`.

Addresses are managed separately: `GET/POST /api/v1/addresses`, `GET/PATCH/DELETE /api/v1/addresses/:id` (customer-scoped; default address handling).

### Payments & webhooks

Sources: [`apps/api/src/payments/`](./apps/api/src/payments), ADR-0008.

- **Fake provider** (`FakePaymentAdapter`):
  - `initiatePayment` returns deterministic `providerPaymentId = "fake_<sha256(idempotencyKey) first 32 hex>"`. It makes no network call and never completes a payment by itself.
  - Webhook contract (proposed fake-provider shape, Zod-validated after signature check):
    - Headers: `x-payment-signature`, `x-payment-timestamp`
    - Signature: `hex(HMAC-SHA256(PAYMENT_WEBHOOK_SECRET, "<timestamp>.<rawBody>"))` (over exact raw body bytes)
    - Timestamp tolerance: **±300 seconds**
    - Event JSON body: `{ providerEventId, type: 'payment.succeeded' | 'payment.failed', providerPaymentId, orderId (uuid), amountMinor, currency, failureCode? }`
- `POST /api/v1/payments/webhook` is public (providers have no session) but exempt from the Origin check and authenticated by HMAC + timestamp; rate-limited before verification.
- **Webhook processing** (`PaymentsService.handleWebhook`) in one transaction:
  1. Verify signature/timestamp first; invalid → `401`. Malformed JSON or invalid payload → `400`.
  2. Insert `PaymentEvent` with `ON CONFLICT (provider, provider_event_id) DO NOTHING`; a duplicate event returns `{ received: true, duplicate: true }` with **no effect**. (Dedupe/lookups run under admin context, then the transaction switches to the order customer's context for mutations.)
  3. Lock the `Payment` row (`FOR UPDATE`) by provider + provider payment id, check `payload.orderId` matches the payment's order, then lock the `Order` row (`FOR UPDATE`). Unknown payment/order → `404`.
  4. If payment is not `PENDING`, mark the event processed and return `{ received: true, duplicate: false }` with no effect. Otherwise verify `amountMinor` and `currency` equal the stored payment → mismatch is `400`. Lock `InventoryReservation` rows for the order `FOR UPDATE ORDER BY variant_id ASC`.
  5. `payment.succeeded` for `PENDING_PAYMENT` with all reservations `HELD`: for each held reservation lock inventory, verify `on_hand`/`reserved` cover the quantity, decrement **both** `on_hand` and `reserved` by the reserved quantity, increment `version`, and append a `StockMovement` (`delta: -quantity`, `reason: SALE`, `refType: Order`, `refId: order.id`, `actorId: null`); mark the reservation `COMMITTED`; mark `Payment SUCCEEDED` (`failureCode: null`), `Order PAID`, add `OrderStatusHistory` (`PENDING_PAYMENT → PAID`, reason `PAYMENT_SUCCEEDED`), and write an `Order` outbox event `ORDER_PAID` with payload `{ orderId, orderNumber, customerId, totalMinor, currency }` and `traceContext: { requestId }`. Mark the event processed. (The worker's `outbox` queue handler creates the email/notification jobs from this outbox event.)
  6. `payment.succeeded` for an `EXPIRED` order: sums non-`HELD` reservation quantities per variant, locks those inventory rows in sorted variant order, and checks `on_hand - reserved >= needed`. If stock **cannot** be re-reserved, marks `Payment REFUND_REQUIRED`, marks the event processed, and commits (no order/stock change). If stock **can** be re-reserved, throws `409 ConflictException` (transaction rolls back, no effect) because `EXPIRED → PAID` is blocked by open decision `OPEN-SM-4`. A `PENDING_PAYMENT` order with any non-`HELD` reservation also throws `409` and rolls back; other order states with a `PENDING` payment are acknowledged with no change.
  7. `payment.failed`: mark `Payment FAILED` (with `failureCode` if supplied). If the order is `PENDING_PAYMENT`, for each `HELD` reservation lock inventory, decrement **only** `reserved` by the quantity (increment `version`), mark the reservation `RELEASED`, mark `Order PAYMENT_FAILED`, and add `OrderStatusHistory` (`PENDING_PAYMENT → PAYMENT_FAILED`, reason `PAYMENT_FAILED`). **No `StockMovement` and no outbox event are written in this failure path.** `EXPIRED` orders stay `EXPIRED`. Mark the event processed.
- Payment final states (`SUCCEEDED`, `FAILED`, `REFUND_REQUIRED`) never change.
- No retry transition exists from `PAYMENT_FAILED` (`OPEN-SM-9`).

### Orders, fulfilment & admin

Source: [`apps/api/src/admin/`](./apps/api/src/admin), [`docs/state-machines.md`](./docs/state-machines.md).

- **Customer order views**: `GET /api/v1/orders` and `GET /api/v1/orders/:id` (present order, merchant orders, item snapshots, payment info, status history, shipping snapshot).
- **Admin endpoints** (`ADMIN` only):
  - `GET /api/v1/admin/orders` (cursor pagination, status filter), `GET /api/v1/admin/orders/:id`
  - `PATCH /api/v1/admin/merchant-orders/:id/status` — validates legal `MerchantOrder` transitions: `PENDING → ACCEPTED → PACKED → SHIPPED → DELIVERED`, and `PENDING | ACCEPTED → CANCELLED`; records history/audit.
  - `DELETE /api/v1/admin/merchant-orders/:id/cancel`
  - `GET /api/v1/admin/audit-logs` (cursor-paginated), `GET /api/v1/admin/analytics` (total orders/revenue, average order value, top-selling product)
- **State machines** (approved transitions only; illegal transitions are rejected with domain errors and write no history):
  - Order: `PENDING_PAYMENT → PAID | EXPIRED | CANCELLED | PAYMENT_FAILED`; `PAID → COMPLETED`; `PAID → CANCELLED` only while no merchant order has shipped.
  - MerchantOrder: as above.
  - Payment: `PENDING → SUCCEEDED | FAILED | REFUND_REQUIRED`.
  - Reservation: `HELD → COMMITTED | RELEASED | EXPIRED`.
  - Merchant: `PENDING → APPROVED | REJECTED`; `APPROVED ↔ SUSPENDED`.
  - Product: `DRAFT → ACTIVE`; `ACTIVE ↔ ARCHIVED`.
- **Audit log**: append-only (`AuditLog_append_only_trigger`), stores actor, action, entity, IP and request ID; used for merchant review decisions, file rejection, identity security events and admin work.
- **Open state-machine questions** are tracked in `docs/open-questions.md` (e.g., `OPEN-SM-1`…`OPEN-SM-10`, `OPEN-PAY-6`). Do not implement unapproved transitions.

### Notifications & mail

Sources: [`apps/api/src/notifications/`](./apps/api/src/notifications), worker mail/notification handlers.

- **In-app notifications** (`Notification`): stored per user (`userId`, `type`, `payload` JSON, `read_at`), created by the worker's notification queue handler from outbox events.
- **API**:
  - `GET /api/v1/notifications/stream` — **Server-Sent Events** stream (`text/event-stream`, `X-Accel-Buffering: no`). Sends an initial `connected` event, keeps an in-process subscriber per user, cleans up on close/error; Nginx proxies it as part of `/api/`.
  - `GET /api/v1/notifications` — cursor-paginated list (`unreadOnly` optional).
  - `POST /api/v1/notifications/read` `{ids}` — mark read.
  - `DELETE /api/v1/notifications` `{ids}` — delete.
- **Emails** are sent via worker `email` queue → `SmtpMailAdapter` (`nodemailer`, no TLS/plain SMTP for Mailpit). API also has a `MailPort`/`SmtpMailAdapter` for synchronous verification/reset emails. Never logs message bodies.
- **Webhook email jobs** are rendered by the worker's outbox handler for order events (see next section).

### Transactional outbox & worker

Sources: [`apps/worker/`](./apps/worker), [`apps/api/src/outbox/`](./apps/api/src/outbox), ADR-0006.

#### Outbox write side (API)

`OutboxService.createEvent(tx, input)` inserts an `OutboxEvent` inside the caller's transaction (`aggregateType`, `aggregateId`, `type`, `payload`, `traceContext`). Checkout (`ORDER_PLACED`), payments (`ORDER_PAID`, `ORDER_CANCELLED`, etc.) and admin actions write events atomically with the business change. `traceContext` may contain a W3C `traceparent` + request ID so the worker can continue the trace.

#### Worker process

`apps/worker/src/main.ts`:
- Calls `loadEnvFile()`, starts tracing (`markethub-worker`) if enabled, creates a Nest **application context** (no HTTP), and registers graceful shutdown on `SIGTERM`/`SIGINT` (25 s force-exit guard).
- Uses Prisma with `@prisma/adapter-pg`; all DB work runs through `withSystemContext()` (transaction-local `app.is_admin = 'true'`, empty user/merchant IDs) because system operations cross tenant boundaries.
- Runs a tiny scrape-only HTTP server on `METRICS_PORT` (default `9464`): `GET /metrics` (Prometheus text) and `GET /health` → `{"status":"ok"}`.

#### Outbox relay (`OutboxRelayService`)

- Polls every **5 s** (batch size 100) for `OutboxEvent` rows where `published_at IS NULL AND dead_letter = false AND attempts < 5`, ordered by `created_at`.
- For each candidate, **claims** it atomically with a conditional `UPDATE ... SET attempts = attempts + 1 WHERE id = $1 AND published_at IS NULL AND dead_letter = false AND attempts < 5 RETURNING ...`. If no row is returned, another worker/attempt claimed it, so it is skipped.
- Routes by `type` to BullMQ queues:
  - `ORDER_PLACED | ORDER_PAID | ORDER_CANCELLED | ORDER_COMPLETED | MERCHANT_ORDER_STATUS_CHANGED` → `outbox` queue (`attempts: 5`, exponential backoff 1000 ms)
  - `SEND_EMAIL` → `email` queue (`attempts: 3`, backoff 2000 ms)
  - `CREATE_NOTIFICATION` → `notification` queue (`attempts: 3`, backoff 1000 ms)
  - `RESERVATION_EXPIRED` → `reservation-expiry` queue (`attempts: 3`, backoff 1000 ms)
  - Unknown types → marked `dead_letter` immediately and logged as a version/config mismatch.
- Only after a **successful enqueue** does it set `published_at` and increment `outbox_events_published_total{type}`. Enqueue failure increments `outbox_events_failed_total{type}`, leaves `published_at` NULL for retry, and dead-letters once `attempts >= 5`.
- Backlog recovery: restart the worker and committed rows are republished; jobs are idempotent (see below). Dead-lettered rows are visible in the `OutboxEvent` table (inspect payload, fix cause, reset `attempts = 0, dead_letter = false` as owner — see `docs/runbooks.md`).

#### Queues & handlers

All BullMQ queues/workers connect using `REDIS_URL`; default job retention: `removeOnComplete: 100`, `removeOnFail: 500`.

| Queue | Consumer | Behavior |
|---|---|---|
| `outbox` | `OutboxQueueHandler` (concurrency 10) | Processes `ORDER_*` / `MERCHANT_ORDER_STATUS_CHANGED`: resolves recipients from DB, enqueues emails on `email` and in-app notifications on `notification` with **deterministic BullMQ job IDs** (`${outboxEventId}:email`, `:notification`, `:email-confirmation`, etc.) so retries don't duplicate jobs. Wraps work in a `CONSUMER` span `outbox <TYPE>` using stored trace context. Re-enqueues `SEND_EMAIL`/`CREATE_NOTIFICATION`/`RESERVATION_EXPIRED` jobs. Unknown type → `deadLetter` in DB. |
| `email` | `EmailQueueHandler` (concurrency 5) | Sends email via `MailPort` (SMTP → Mailpit locally). Logs recipient/subject only. |
| `notification` | `NotificationQueueHandler` (concurrency 10) | Inserts a `Notification` row in `withSystemContext`. |
| `reservation-expiry` | `ReservationExpiryHandler` (concurrency 5) + sweeper | Processes `expire` jobs: in one transaction loads the reservation, skips if not `HELD`, atomically updates `HELD → EXPIRED` conditionally, decrements `InventoryItem.reserved`, appends `StockMovement` (`delta: 0`, `reason: EXPIRY`). A **60 s in-process sweeper** also finds `HELD` reservations with `expires_at < now` (limit 100) and enqueues expiry jobs, so work interrupted by a stopped worker resumes. |

Worker metrics exposed: `worker_jobs_processed_total{queue,outcome}`, `worker_job_duration_seconds{queue}`, `outbox_events_published_total{type}`, `outbox_events_failed_total{type}`, plus Node defaults. (Only the `outbox` queue records job metrics — see gaps.)

**Idempotency & failure model:** at-least-once delivery with idempotent processing — the relay only marks published after enqueue; outbox consumer uses fixed job IDs; reservation expiry uses a conditional `WHERE status = 'HELD'` update; payment webhooks are deduplicated by `PaymentEvent` uniqueness and row locks.

---

## Database schema & migrations

Sources: [`apps/api/prisma/schema.prisma`](./apps/api/prisma/schema.prisma), [`apps/api/prisma/migrations/`](./apps/api/prisma/migrations).

### Conventions

- **UUID v7** primary keys using PostgreSQL `uuidv7()` (defaults in SQL migrations).
- `created_at` / `updated_at` are `timestamptz(6)` where applicable.
- **Money** is `amount_minor`/`*_minor` stored as integers (64-bit `BIGINT` for order/payment amounts after the corrective migration) plus a 3-letter uppercase `currency` (CHECK-constrained); never floating point.
- Every merchant-owned table carries `merchant_id` and an RLS policy scoped to it.
- Correctness constraints live in PostgreSQL: foreign keys (including composite `(id, merchant_id)` targets), unique constraints, CHECKs and indexes.
- Hand-written/reviewed SQL migrations are used where Prisma cannot express database features.

### Models (26)

`User`, `RefreshToken`, `UserToken`, `AuditLog`, `Merchant`, `MerchantMember`, `Category`, `Product`, `ProductVariant`, `ProductImage`, `FileAsset`, `InventoryItem`, `StockMovement`, `Cart`, `CartItem`, `InventoryReservation`, `Address`, `Order`, `MerchantOrder`, `OrderItem`, `OrderStatusHistory`, `Payment`, `PaymentEvent`, `IdempotencyKey`, `OutboxEvent`, `Notification`.

### Migrations (in apply order)

| Migration | Contents (summary) |
|---|---|
| `20261216101405_identity` | Users, refresh tokens, user tokens, audit log, RLS |
| `20261216120014_merchants_tenancy` | Merchants, merchant members and tenancy RLS |
| `20261216124441_fix_rls_policies` | RLS policy repairs |
| `20261216180000_catalog` | Categories, products, variants, images |
| `20261217000000_inventory_cart` | Inventory, stock movements, carts, cart items |
| `20261217023647_checkout` | Addresses, orders, merchant orders, items, history, reservations, payment |
| `20261217030000_checkout_rls_tighten` | Tightened checkout RLS policies (guarded `NULLIF` casts) |
| `20261217040000_payments_webhooks` | `PaymentEvent` dedupe and payment webhook schema |
| `20261217070000_rls_corrective_and_constraints` | Corrective RLS policies for all modules (guarded `NULLIF` casts, guest cart clause), grants to `markethub_app`, missing composite-FK unique keys, CHECK constraints, BIGINT money columns, append-only/immutability/order-transition triggers, idempotency/outbox/notification/payment-event policies |
| `20261217080000_m9_async_backbone` | M9 outbox/async backbone changes |
| `20261217090000_notification_rls` | Notification RLS |
| `20261219_fix_merchant_logo_fk` | Merchant logo FK fix |
| `20261219000000_resolve_critical_rls_and_expiry` | Critical RLS and expiry resolution |

### Roles & RLS mechanics

- `infra/postgres/init-app-role.sql` creates `markethub_app LOGIN PASSWORD 'markethub_app_dev' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE` on first Postgres initialization.
- Every migration grants table/sequence privileges to `markethub_app` (see section 1 of the corrective migration).
- `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on tenant tables; owner bypasses RLS (for migrations only).
- Policies read transaction-local settings:
  - `app.current_user_id` (uuid or empty)
  - `app.current_merchant_id` (uuid or empty)
  - `app.is_admin` (boolean text)
  - `app.current_guest_token` (text)
- All casts from settings are guarded: `NULLIF(current_setting('app.x', true), '')::uuid` (and `::boolean`) — an empty/unset setting becomes `SQL NULL`, not a cast error. If you add a policy, follow this pattern.
- Triggers in the corrective migration:
  - `AuditLog_append_only_trigger` — audit rows cannot be updated/deleted
  - `stock_movement_append_only_trigger` — stock movements append-only
  - `order_item_immutable_trigger` — order item snapshots immutable
  - `order_status_transition_guard_trigger` — guards legal order status transitions

### Safe migration workflow

- Runtime connection string: `DATABASE_URL` (app role, RLS enforced). Migrations: `MIGRATE_DATABASE_URL` (owner), chosen automatically by `apps/api/prisma.config.ts`.
- **Never edit an already-applied migration** unless explicitly directed. Write new additive migrations.
- **Never run** `prisma db push`, schema reset, `drop`, `truncate`, or force-reset as a shortcut.
- Preferred workflow: `pnpm --filter @markethub/api exec prisma migrate dev --create-only`, review and hand-edit generated SQL (RLS/triggers/constraints), then apply with `prisma migrate deploy` (or `migrate dev` for local).
- Test migrations against a disposable database first: create a scratch DB, run `prisma migrate deploy` against it with `MIGRATE_DATABASE_URL` pointing there, inspect `_prisma_migrations`, then drop the scratch DB.
- `markethub_app` must not own tables or run DDL.

---

## API reference

All routes are under `/api/v1` unless noted. Errors use RFC 9457 problem details with a `requestId`. Pagination uses `items` + `nextCursor`. Auth is cookie-based (`mh_access`/`mh_refresh`); `@Public()` routes are marked below. State-changing requests require the `Origin` header matching `APP_ORIGIN` (except the signed payment webhook).

### Non-prefixed

| Method & path | Access | Description |
|---|---|---|
| `GET /health` | Public | Liveness: process is up |
| `GET /health/ready` | Public | Readiness: Postgres + Redis checks; 503 while draining |
| `GET /metrics` | Internal | Prometheus metrics for the API (port 3001 only; not proxied by Nginx) |
| `GET /__diag/not-found`, `/__diag/boom`, `/__diag/slow` | Public | Diagnostics used by tests |

Through Nginx: `/api/health` → `/health`, `/api/health/ready` → `/health/ready`.

### Auth (`/auth`)

| Method & path | Access | Description |
|---|---|---|
| `POST /auth/register` | Public | Register `{fullName, email, password}` → `201 {user}` |
| `POST /auth/login` | Public | Verify credentials, set cookies, return `{user}` |
| `POST /auth/refresh` | Public (cookie) | Rotate refresh token, issue new access cookie; reuse detection revokes family |
| `POST /auth/logout` | Public (cookie) | Revoke refresh token/family, clear cookies |
| `POST /auth/verify-email/request` | Public | Send verification email (rate-limited) |
| `POST /auth/verify-email` | Public | Consume `{token}` |
| `POST /auth/password/forgot` | Public | Send reset email if account exists (rate-limited) |
| `POST /auth/password/reset` | Public | Reset password with `{token, newPassword}` |
| `GET /auth/me` | Auth | Current authenticated user |

### Merchants (`/merchants`)

| Method & path | Access | Description |
|---|---|---|
| `POST /merchants` | Auth | Apply to create a merchant shop |
| `GET /merchants/me` | Auth | Caller's merchants |
| `GET /merchants` | Admin | All merchants (filterable by status) |
| `GET /merchants/:id` | Auth/member or Admin | Merchant detail |
| `PATCH /merchants/:id` | Owner or Admin | Update merchant profile |
| `POST /merchants/:id/review` | Admin | Approve / reject / suspend / reinstate with reason |
| `GET /merchants/:id/members` | Owner or Admin | List members |
| `POST /merchants/:id/members` | Owner or Admin | Add member (`STAFF`/`OWNER`) |
| `PATCH /merchants/:id/members/:memberId` | Owner or Admin | Update member role |
| `DELETE /merchants/:id/members/:memberId` | Owner or Admin | Remove member |

### Catalog (`/catalog`)

| Method & path | Access | Description |
|---|---|---|
| `GET /catalog/categories` | Public | Active/all categories (cursor paginated) |
| `GET /catalog/categories/:id` | Public | Category detail |
| `POST /catalog/categories` | Admin | Create category |
| `PATCH /catalog/categories/:id` | Admin | Update category |
| `PATCH /catalog/categories/:id/archive` | Admin | Archive category |
| `DELETE /catalog/categories/:id` | Admin | Delete unreferenced category (constraints apply) |
| `GET /catalog/products` | Public | Public catalogue list (`cursor`, `limit`, `category`, `merchant`, `q`) |
| `GET /catalog/products/mine` | Auth | Caller's merchant products (`merchant` query) |
| `GET /catalog/products/:id` | Public | Product detail incl. variants, images, merchant summary |
| `POST /catalog/products` | Owner/Admin | Create product (`DRAFT` initially) |
| `PATCH /catalog/products/:id` | Owner/Admin | Update product (status transitions validated) |
| `POST /catalog/products/:id/variants` | Owner/Admin | Add variant |
| `PATCH /catalog/products/:id/variants/:variantId` | Owner/Admin | Update variant |
| `POST /catalog/products/:id/images` | Owner/Admin | Attach `VALIDATED` file asset as product image |
| `PATCH /catalog/products/:id/images/:imageId` | Owner/Admin | Reorder/alt text |

### Files (`/files`)

| Method & path | Access | Description |
|---|---|---|
| `POST /files/presign` | Auth (merchant member/Admin) | Create `PENDING` FileAsset + presigned POST |
| `POST /files/:id/complete` | Auth (merchant member/Admin) | Verify uploaded object, validate magic bytes, generate variants, mark `VALIDATED`/`REJECTED` |
| `GET /files` | Auth | List files (cursor, `merchant`, `status`) |
| `GET /files/:id` | Auth | File metadata |
| `GET /files/:id/url` | Auth | Short-lived object URL (presigned GET unless `S3_PUBLIC_URL`) |

### Inventory (`/inventory`)

| Method & path | Access | Description |
|---|---|---|
| `POST /inventory/variants/:variantId/adjust` | Merchant Owner/Staff | Adjust stock (`delta`, `reason`, optional `refType`/`refId`) with movement log |
| `GET /inventory/variants/:variantId` | Merchant | Current `onHand`, `reserved`, `available` |
| `GET /inventory/variants/:variantId/movements` | Merchant | Append-only stock movement history |

### Cart (`/cart`)

| Method & path | Access | Description |
|---|---|---|
| `POST /cart/guest-token` | Public | Issue server-generated guest token |
| `GET /cart` | Public or Auth | Current cart with variant-enriched items (guest via `X-Guest-Token`) |
| `POST /cart/items` | Public or Auth | Add/increment item (`variantId`, `quantity`) |
| `PATCH /cart/items/:variantId` | Public or Auth | Update quantity |
| `DELETE /cart/items/:variantId` | Public or Auth | Remove item |
| `POST /cart/merge` | Auth | Merge guest cart (`guestToken`) into user cart, capped at available stock |

### Checkout & orders

| Method & path | Access | Description |
|---|---|---|
| `POST /checkout` | Auth | Create order from cart; requires `Idempotency-Key`; body `{addressId}`; `201 {order}` |
| `GET /orders` | Auth | Caller's orders (cursor paginated) |
| `GET /orders/:id` | Auth | Caller's order detail (merchant orders, snapshots, payment, history) |
| `GET /addresses` | Auth | Caller's addresses |
| `POST /addresses` | Auth | Create address |
| `GET /addresses/:id` | Auth | Address detail |
| `PATCH /addresses/:id` | Auth | Update address |
| `DELETE /addresses/:id` | Auth | Delete address |

### Payments

| Method & path | Access | Description |
|---|---|---|
| `POST /payments/webhook` | HMAC signature | Provider webhook (`x-payment-signature`, `x-payment-timestamp`); deduplicated via `PaymentEvent` |

### Notifications (`/notifications`)

| Method & path | Access | Description |
|---|---|---|
| `GET /notifications/stream` | Auth | SSE stream of notifications for the current user |
| `GET /notifications` | Auth | List notifications (cursor; `unreadOnly`) |
| `POST /notifications/read` | Auth | Mark `{ids}` read |
| `DELETE /notifications` | Auth | Delete `{ids}` |

### Admin (`/admin`, Admin only)

| Method & path | Access | Description |
|---|---|---|
| `GET /admin/orders` | Admin | All orders (cursor, status filter) |
| `GET /admin/orders/:id` | Admin | Order detail with payments, merchant orders, items |
| `PATCH /admin/merchant-orders/:id/status` | Admin | Transition merchant order status (validated against state machine) |
| `DELETE /admin/merchant-orders/:id/cancel` | Admin | Cancel merchant order (legal transitions only) |
| `GET /admin/audit-logs` | Admin | Audit log list (cursor paginated) |
| `GET /admin/analytics` | Admin | Aggregate sales analytics |

---

## Web application

Source: [`apps/web/`](./apps/web). Next.js App Router, React 19, Tailwind CSS 4, TanStack Query for server state, Zustand only for small UI state (never server data or tokens).

### Routes

| Path | Description |
|---|---|
| `/` | Storefront hero with links to `/products` and `/login` |
| `/products` | Product catalogue with search/category filters and infinite loading (`ProductListClient`) |
| `/products/[id]` | Server-rendered product detail with variants, quantity, add-to-cart, image gallery (`ProductDetail`) |
| `/login` | Login form; redirects to sanitized `next` param (default `/account`); attempts guest cart merge |
| `/register` | Registration form; triggers verification email request; shows "check your email" |
| `/verify-email` | Consumes `?token=`, resend form |
| `/forgot-password` | Request reset email (always same message) |
| `/reset-password` | Consume `?token=`, set new password |
| `/account` | Server-rendered account overview (profile, role, verification status, links, sign out) |
| `/account/addresses` | Address CRUD |
| `/merchant-apply` | Apply to become a merchant (redirects if already has a shop) |
| `/cart` | Full cart page with items, quantity steppers, remove, subtotal estimate, checkout link |
| `/checkout` | Address picker/form, server-priced summary, places order with stable `Idempotency-Key` |
| `/checkout/success` | Order confirmation, hold countdown while `PENDING_PAYMENT`, payment status, order detail view; polls order every 5 s while pending |
| `/orders` | Customer order history with infinite loading |
| `/orders/[id]` | Order detail + hold countdown when pending |
| `/merchant` | Merchant dashboard: user's shops, status, links to products |
| `/merchant/[merchantId]/products` | Merchant product grid (server rendered), add/edit links, merchant switcher |
| `/merchant/[merchantId]/products/new` | Create product (`ProductForm` in create mode) |
| `/merchant/[merchantId]/products/[id]/edit` | Edit product (`ProductForm` in edit mode) |
| `/admin` (layout guard) | Admin shell; server layout requires authenticated `ADMIN`; nav: Orders, Merchants, Analytics, Audit Logs |
| `/admin/orders` | Admin order list with status filter and cursor pagination |
| `/admin/orders/[id]` | Admin order detail / merchant-order status controls |
| `/admin/merchants` | Merchant review queue with status tabs and Approve/Reject/Suspend/Reinstate |
| `/admin/analytics` | Sales analytics summary |
| `/admin/audit-logs` | Audit log table with load-more |
| `/admin/observability` | Health/readiness cards polling `/api/health` and `/api/health/ready` every 30 s + Grafana/Prometheus links |

Route groups (`(storefront)`, `(auth)`, `(customer)`, `(account)`) share layouts with the header/footer or centered auth shell. There is no `middleware.ts`; access checks happen in server layouts/pages via `serverApiRequest` redirects, plus client redirects for 401s.

### Data fetching & state

- **Browser client** (`lib/api/client.ts`):
  - Base path `/api/v1` (relative, so it goes through Nginx), always `credentials: 'include'`.
  - On `401` with `refreshOn401: true`, performs a single-flight `POST /api/v1/auth/refresh` (5 s grace after a recent success) and retries the original request once.
  - Parses RFC 9457 problem details into `ApiError` (status, title, detail, requestId, field errors) — UI shows `title`/`detail`, never raw codes.
  - `idempotencyKey` option sets the `Idempotency-Key` header.
- **Server client** (`lib/api/server.ts`):
  - Reads `NEXT_PUBLIC_API_ORIGIN ?? API_ORIGIN ?? 'http://localhost:18080'`, strips trailing slash, appends `/api/v1`.
  - Forwards incoming `Cookie` via `next/headers` (`cookies()`), `cache: 'no-store'`, used by Server Components.
- **TanStack Query** (`lib/query/`):
  - `makeQueryClient`: queries `staleTime: 30s`, `retry: 1`, `refetchOnWindowFocus: true`; mutations `retry: 0`. Created per component tree via `useState` (no module singleton) and provided by `QueryClientProviderWrapper` in `app/layout.tsx`.
  - Hooks: `useSession` (`/auth/me`), `useCart(guestToken?)`, `useAddToCart`, `useUpdateCartItem`, `useRemoveCartItem`, `useMergeCart`, `useAddresses`, `useCreateAddress`, `useCheckout`, `useOrders`, `useOrder` (polls every 5 s while `PENDING_PAYMENT`), product hooks.
  - Cart query keys are scoped by identity: `['cart','detail', guestToken ?? 'session']`.
- **Zustand**:
  - `stores/guest-token-store.ts` — persisted to localStorage under `mh_guest_token` (`persist` middleware); `issueToken()` calls `POST /cart/guest-token`; header triggers issuance for unauthenticated visitors.
  - `stores/ui-store.ts` — `cartOpen`, `mobileMenuOpen`.
- **Checkout UI**: keeps one `Idempotency-Key` (`crypto.randomUUID()`) per checkout attempt, reused across retries and double-clicks; rotates only when cart contents change or after a successful order. The request body contains only `{ addressId }`; totals in `OrderSummary` are display-only.
- **No payment widget**: the UI shows payment state from the order (`SUCCEEDED`, `FAILED`, `REFUND_REQUIRED`, or processing) and the reservation countdown. Payment outcomes arrive via provider webhook server-side.
- **Styling**: Tailwind CSS 4 with `@import "tailwindcss"` and `@theme` tokens in `app/globals.css` (colors/radii, teal primary, zinc neutrals, tabular numerals); Inter font via `next/font/google` (`--font-inter`); `cn()` helper using `clsx` + `tailwind-merge`; UI primitives in `components/ui`; Sonner toaster bottom-right; `OfflineBanner` listens to online/offline events.
- **Next config**: `output: 'standalone'`, Turbopack CSS loader `@tailwindcss/turbopack`.
- **Web tracing**: `instrumentation.ts` imports `instrumentation.node.ts` only on the Node runtime when `OTEL_ENABLED === 'true'`; exports OTLP HTTP traces to `${OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces` with service `OTEL_SERVICE_NAME ?? 'markethub-web'`; failures are swallowed.

---

## Observability

Source: [`apps/api/src/observability/`](./apps/api/src/observability), [`apps/worker/src/observability/`](./apps/worker/src/observability), [`infra/observability/`](./infra/observability), ADR-0011.

### Logs

- Structured pino logs in API and worker; pretty single-line in development.
- Request IDs from `x-request-id` (or generated), included in log lines, problem details, audit logs, and error responses.
- Sensitive headers (`authorization`, `cookie`, `set-cookie`) are redacted. No tokens/passwords/secrets/message bodies are logged.

### Metrics (Prometheus)

**API** (`GET /metrics` on port 3001, excluded from `/api/v1` prefix and not proxied by Nginx):

| Metric | Labels | Meaning |
|---|---|---|
| `http_requests_total` | `method`, `route`, `status_code` | Request counter (route is the route template, bounded cardinality) |
| `http_request_duration_seconds` | `method`, `route`, `status_code` | Request duration histogram |
| `checkout_attempts_total` | `outcome` (`success`/`failure`) | Checkout attempts |
| `checkout_duration_seconds` | `outcome` | Checkout duration histogram |
| `orders_created_total` | `currency` | Orders created by checkout |
| Node defaults (`process_*`, etc.) | service `api` | – |

**Worker** (`GET /metrics` on `METRICS_PORT`, default 9464):

| Metric | Labels | Meaning |
|---|---|---|
| `worker_jobs_processed_total` | `queue`, `outcome` | Queue job outcomes (currently only `outbox` queue) |
| `worker_job_duration_seconds` | `queue` | Queue job duration histogram |
| `outbox_events_published_total` | `type` | Outbox events enqueued to BullMQ |
| `outbox_events_failed_total` | `type` | Outbox enqueue failures |
| Node defaults | service `worker` | – |

### Tracing (OpenTelemetry)

- Opt-in via `OTEL_ENABLED=true` (API/worker parse `true|1|yes`; web checks exact `'true'`).
- API and worker start `NodeSDK` with `getNodeAutoInstrumentations()` + OTLP/HTTP exporter to `${OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces`; default service names `markethub-api`, `markethub-worker`, `markethub-web`; `deployment.environment.name` from `NODE_ENV`.
- Checkout stores a serialized `traceparent` in `OutboxEvent.trace_context`; the worker's outbox handler continues it as a `CONSUMER` span named `outbox <TYPE>` (e.g., `outbox ORDER_PLACED`). Other outbox events currently propagate only `requestId`.
- If tracing fails to start, the process continues without traces (never fatal).

### Local stack

- **Prometheus** (`infra/observability/prometheus.yml`, 15 s scrape): jobs `markethub-api` targets `api:3001` and `host.docker.internal:3001`; `markethub-worker` target `worker:9464`; `prometheus` itself. In prod the host target simply goes down.
- **OTel Collector** (`infra/observability/otel-collector.yml`): OTLP HTTP `:4318` and gRPC `:4317`; batch processor; **debug exporter** logs spans/metrics/logs (replace with Tempo/Jaeger in real deployments).
- **Grafana** (`infra/observability/grafana/`, http://localhost:3002, `admin`/`admin` or `GRAFANA_ADMIN_PASSWORD`): provisioned Prometheus datasource and the **"MarketHub — Checkout & API (M13)"** dashboard (`checkout.json`): checkout attempts/s, orders created/s, checkout p95, HTTP 5xx/s by route, HTTP p95 by route, worker jobs/s by queue, outbox published vs failed/s, scrape targets up.
- **Runbooks**: `docs/runbooks.md` covers checkout slowness, worker/outbox backlog and replay, payment incidents, tenant-isolation scares, deploy/rollback, secret rotation and observability-stack outages.

---

## Testing & CI

### API tests (`apps/api/test`, Jest + Supertest)

```bash
pnpm --filter @markethub/api test
```

- Config: `apps/api/jest.config.js` (`ts-jest`, node env, roots `test/`, regex `*.spec.ts`, `clearMocks: true`, `maxWorkers: 1`).
- Specs: `identity.spec.ts`, `merchants.spec.ts`, `catalog.spec.ts`, `inventory-cart.spec.ts`, `checkout.spec.ts`, `payments.spec.ts`, `admin.spec.ts`, `observability.spec.ts`, `authorization-matrix.spec.ts`.
- They build a Nest app with real `PrismaModule` and modules, use Supertest against the HTTP layer, and require **PostgreSQL running** with migrations applied. Test files default `DATABASE_URL` to `markethub_owner` only if not already set; in CI the env sets `DATABASE_URL` to the non-owner `markethub_app` so RLS is exercised (create that role first — see CI). Tests set `NODE_ENV=test`, test secrets and `APP_ORIGIN`.
- High-risk behaviours covered include concurrent stock races, double-submit idempotency, webhook replay, illegal transitions, merchant A vs B isolation, order price snapshots, and worker recovery.

### Web tests

```bash
pnpm --filter @markethub/web test        # Vitest unit/component tests (jsdom)
pnpm --filter @markethub/web typecheck   # next typegen && tsc --noEmit
pnpm --filter @markethub/web lint
```

- Vitest config: `apps/web/vitest.config.ts` (`@vitejs/plugin-react`, `jsdom`, `tests/**/*.{test,spec}.{ts,tsx}`, alias `@` → `apps/web/`).
- Tests under `apps/web/tests/`: money formatting, status styles, countdown, checkout page (idempotency key stability), success page, product card, orders pages, observability helpers.

### E2E (Playwright)

```bash
# Stack must be running behind Nginx at http://localhost:18080 with Mailpit at :8025
pnpm --filter @markethub/web test:e2e
```

- Config: `apps/web/playwright.config.ts` — `testDir: './e2e'`, 30 s timeout, headless Chromium, `baseURL: 'http://localhost:18080'`, no `webServer` block.
- Specs: `smoke.spec.ts`, `auth.spec.ts` (register → Mailpit verify → login → httpOnly/SameSite cookie assertions → refresh on missing access cookie → logout → reset), `checkout-journey.spec.ts` (race for one unit, double click checkout, snapshot price), `accessibility.spec.ts`.

### Load testing

```bash
k6 run load-tests/checkout-load-test.js
```

`load-tests/checkout-load-test.js` ramps to 50 VUs over 30 s, holds 1 m, ramps down; thresholds: `http_req_duration p95 < 500ms`, `http_req_failed < 5%`, `checkout_success_rate > 90%`, `checkout_duration p95 < 1000ms`. `load-tests/k6-report.md` is a results template.

### CI (`.github/workflows/ci.yml`)

1. **checks**: Postgres 18 service; install; `prisma:migrate:deploy` as owner; create non-owner `markethub_app`; `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (with `DATABASE_URL` = `markethub_app` so RLS is exercised).
2. **e2e**: builds packages/API; starts `core` Compose services; migrates; starts API and web dev server; runs Playwright; uploads logs; tears down.
3. **observability/infra validation**: validates Grafana/Prometheus configs and the production Compose overlay with dummy secrets; builds all three hardened images; checks they run as non-root.

---

## Production & deployment

Source: [`infra/docker-compose.prod.yml`](./infra/docker-compose.prod.yml), [`infra/Dockerfile.*`](./infra), [`infra/nginx/nginx.prod.conf`](./infra/nginx/nginx.prod.conf), ADR-0012.

### Production images

All multi-stage (`node:24-alpine` base), run as non-root `USER node`, no build tools in the runner, Node is PID 1:

- **`Dockerfile.api`**: installs workspace deps, builds config/contracts/API, prunes dev deps; copies `dist`, Prisma schema/migrations, packages; `EXPOSE 3001`; healthcheck `GET /health` on `:3001`; `CMD node dist/main.js`.
- **`Dockerfile.worker`**: builds config/contracts/worker; generates Prisma client; `EXPOSE 9464`; healthcheck `GET /health` on `:9464`; `CMD node dist/main.js`.
- **`Dockerfile.web`**: builds contracts + `next build` (standalone); copies `.next/standalone`, `.next/static`, `public`; `EXPOSE 3000`; `Cmd node apps/web/server.js`; healthcheck `GET /` on `:3000`.

### Production overlay

Usage (from `infra/` or with `-f infra/...`):

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml \
  --profile core --profile observability up -d --build
```

- Adds `api` and `web` services to the `core` profile; overrides `nginx` to mount `nginx.prod.conf` with upstreams `api:3001` and `web:3000`, adds hardening headers (`X-Content-Type-Options nosniff`, `X-Frame-Options DENY`, `Referrer-Policy same-origin`), and does **not** proxy `/metrics`.
- Every required secret uses Compose `${VAR:?message}` so startup fails closed when missing:
  - `POSTGRES_PASSWORD`, `MARKETHUB_APP_PASSWORD`, `REDIS_PASSWORD` (Redis runs with `--requirepass`), `APP_ORIGIN`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`.
  - Optional with defaults: `LOG_LEVEL`, `PAYMENT_PROVIDER`, `MAIL_*`, `S3_REGION`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE`, `OTEL_ENABLED` (API/worker pinned `true`), `OTEL_EXPORTER_OTLP_ENDPOINT` (`http://otel-collector:4318`).
- API/web/worker containers set `NODE_ENV=production`, `no-new-privileges:true`, `cap_drop: [ALL]`, `restart: unless-stopped`.
- Runtime role uses `markethub_app`; `MIGRATE_DATABASE_URL` uses `markethub_owner` (for migrations run separately).
- Config validation rejects dev-default secrets and requires `DATABASE_URL` + `REDIS_URL` in production (the overlay supplies all of them to API and worker).

### Deploy procedure (summary; full details in `docs/runbooks.md`)

1. Back up Postgres (`pg_dump` as owner) and verify disk space.
2. `git pull` and build images with the overlay command above.
3. Apply migrations as owner:
   ```bash
   DATABASE_URL=$MIGRATE_DATABASE_URL pnpm --filter @markethub/api prisma:migrate:deploy
   ```
4. Roll out containers; verify `curl $APP_ORIGIN/api/health/ready`, place a test order through the fake provider, watch Grafana for one scrape cycle.
5. Rollback = redeploy previous images; migrations are backward-compatible by convention.

### Secrets rotation

Secrets live only in host env/`.env` (never git). Rotating `ACCESS_TOKEN_SECRET` invalidates 10-minute access tokens (clients refresh); rotating `REFRESH_TOKEN_SECRET` forces re-login; rotating `PAYMENT_WEBHOOK_SECRET` must be coordinated with the provider; rotating S3 keys requires updating storage and env. Restart API **and** worker after rotation.

---

## Documentation index

| Document | Contents |
|---|---|
| [`AGENTS.md`](./AGENTS.md) | Mandatory engineering rules: workflow, architecture boundaries, security/RLS, money/inventory/checkout/payments, testing, migration safety, roadmap |
| [`markethub-mentor-prompt.md`](./markethub-mentor-prompt.md) | Original project specification / source of truth for M0 |
| [`docs/prd.md`](./docs/prd.md) | Product requirements: roles, scope, business rules, success criteria |
| [`docs/user-stories.md`](./docs/user-stories.md) | User stories and acceptance criteria |
| [`docs/erd.md`](./docs/erd.md) | Entity relationship diagram and data rules |
| [`docs/state-machines.md`](./docs/state-machines.md) | Six approved state machines and their legal transitions |
| [`docs/adr/`](./docs/adr/) | Accepted ADRs 0001–0012 (modular monolith, PostgreSQL/Prisma migrations, RLS, auth, Redis/BullMQ, outbox, S3 port, payment port/fake provider, search fallback, single-origin Nginx, observability, hardened deployment) |
| [`docs/runbooks.md`](./docs/runbooks.md) | Operational procedures for incidents, deploy/rollback, secret rotation |
| [`docs/open-questions.md`](./docs/open-questions.md) | Open question register (e.g., `OPEN-SM-*`, `OPEN-PAY-6`, `OPEN-CAT-2`) — not implementation instructions |
| [`docs/risks.md`](./docs/risks.md) | M0 risk register (assessment fields unassessed until owned) |
| [`docs/demo-script.md`](./docs/demo-script.md) | Demo video script/shot list (recording not yet in repo) |
| [`docs/case-study.md`](./docs/case-study.md) | Case study narrative |
| [`SECURITY_CHECKLIST.md`](./SECURITY_CHECKLIST.md) | Security verification checklist |
| [`markethub-frontend-rules.md`](./markethub-frontend-rules.md) | Frontend conventions |
| [`load-tests/`](./load-tests/) | k6 checkout load test + report template |

---

## Known gaps & important notes

These are facts about the current codebase that differ from what you might assume from the docs or screenshots:

1. **No image-upload UI in the web app.** The API (`/files/presign`, `/files/:id/complete`, `/files/:id/url`) is fully implemented and `apps/web/lib/api/files.ts` exposes it, but no page/component imports it. Product images are only *displayed* on the product detail page (resolved via `/files/{fileId}/url`). `ProductForm` does not render category or image pickers even though the shared schema supports `categoryId`.
   - Because all `/files` routes require authentication, a signed-out visitor loading a product detail page cannot fetch image URLs through `GET /files/:id/url` (returns `401`); images only resolve when the request carries a valid session cookie. Public file access would require a product/API contract decision.
2. **No merchant fulfilment UI.** The merchant dashboard has no merchant-orders link or fulfilment screens; the API has no merchant-order endpoints yet, and the design is blocked by `OPEN-RLS-4` (merchant access to parent order details under RLS). Do not build this UI on top of an unresolved open question.
3. **Outbox relay does not use `FOR UPDATE SKIP LOCKED`.** It selects candidates without row locks, then claims each event with a conditional atomic `UPDATE ... RETURNING` on `attempts` (optimistic claim). `docs/runbooks.md` and demo script mention `SKIP LOCKED`; rely on the code's actual claim mechanism. No worker `replay` CLI exists — the documented replay is manual SQL reset (`attempts = 0, dead_letter = false` as owner).
4. **Reservation expiry uses an in-process 60 s sweeper** (`setInterval`) that enqueues expiry jobs, plus on-demand jobs, rather than a BullMQ repeatable job.
5. **Trace propagation to the worker is wired for checkout `ORDER_PLACED`**; `ORDER_PAID` (payments service) and admin order events store only `requestId` in `trace_context`, so their worker consumer spans start a new root.
6. **Worker job metrics only cover the `outbox` queue.** Email, notification and reservation-expiry handlers don't call `recordJob`.
7. **Web tracing enablement** requires `OTEL_ENABLED === 'true'` exactly, while API/worker also accept `1`/`yes`.
8. **Synchronous verification/reset emails vs. worker emails.** The API sends verification and password-reset emails directly via `SmtpMailAdapter`; order lifecycle emails are sent asynchronously by the worker from outbox events. Both target the same `MAIL_HOST`/`MAIL_PORT`.
9. **Test defaults.** API test files fall back to `DATABASE_URL=…markethub_owner…` if no env is set, which would bypass RLS locally. CI sets `DATABASE_URL` to `markethub_app`; prefer running tests with the non-owner URL locally too (create the role from `infra/postgres/init-app-role.sql`).
10. **Playwright specs `smoke.spec.ts`/`accessibility.spec.ts`** have been written against an earlier homepage ("MarketHub — Walking Skeleton", `<pre>` health fetch) that the current storefront homepage does not render; they may need updating.
11. **Elasticsearch** service exists only as an optional Compose profile; catalog search is implemented in PostgreSQL (`contains` filters, backed by `SearchPort`/ADR-0009 direction). Do not assume ES is wired into the API.
12. **`docs/risks.md` fields remain `Unassessed`** until a human assesses them; `docs/open-questions.md` is not an implementation source.

---

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `db cannot be reached` / config validation failure on start | Ensure root `.env` exists (API/worker/Prisma call `loadEnvFile()` from cwd; run processes from repo/app directories) or export env vars; verify Postgres is up on `localhost:5432`. |
| `P2007` / Postgres `22P02 invalid input syntax for type uuid: ""` on cart or tenant queries | RLS policy casting an empty setting without `NULLIF`; ensure all migrations applied (`prisma migrate deploy`) and `_prisma_migrations` shows all finished with no rolled-back rows. The corrective migration `20261217070000_rls_corrective_and_constraints` must have applied. |
| Queries return empty unexpectedly in dev | Runtime is connecting as `markethub_owner` (bypasses/doesn't match RLS expectations) or tenant context not set. Runtime must use `markethub_app` (`DATABASE_URL`), and code must use `TenantContextService` / `withSystemContext`. |
| `POST /api/v1/...` returns 403 Origin error | Send `Origin: http://localhost:18080` (matching `APP_ORIGIN`) on state-changing browser-style requests. |
| `GET /api/cart` 404 or fetch errors in browser | Access the app via `http://localhost:18080` (Nginx), not `http://localhost:3000`; browser API calls are relative `/api/v1`. |
| `GET /cart` returns `403 Authentication or guest token required` | Send cookie session or `X-Guest-Token` obtained from `POST /api/v1/cart/guest-token`. |
| Verifying e-mail / password reset doesn't arrive | Check Mailpit at http://localhost:8025 and `MAIL_HOST`/`MAIL_PORT`; check rate limits (5 requests/15 min per account). |
| Webhook returns 401 | Signature must be `hex(HMAC-SHA256(secret, "<timestamp>.<rawBody>"))` with `x-payment-signature` and `x-payment-timestamp` within ±300 s of now; secret must match `PAYMENT_WEBHOOK_SECRET`. |
| Worker starts but nothing is processed | Check `REDIS_URL` reachable, `DATABASE_URL` works, and pending rows exist in `OutboxEvent`. Restarting is safe; look at `outbox_events_published_total` / `_failed_total` and worker logs. |
| Image uploads fail at presign/complete | Need `storage` profile (SeaweedFS on `:8888`) or matching S3 settings; `contentType` must be one of the five allowed image types; file must be ≤ 10 MB; object must be uploaded before `/complete`. |
| Ports already in use | Stop conflicting local Postgres/Redis/web processes or change ports in `.env`/Compose. |
| Migration fails on fresh DB | Ensure you're using `MIGRATE_DATABASE_URL` (owner) and Postgres 18; check logs in `_prisma_migrations`. Do not edit already-applied migrations; fix forward with a new migration. |

---

## Contributing guardrails

Read [`AGENTS.md`](./AGENTS.md) before changing anything. Highlights:

- **Inspect before editing**; preserve existing user changes; minimal, in-scope diffs.
- **Do not add dependencies, upgrade runtimes, or alter config/architecture** without approval.
- **Never trust client input** for prices, stock, totals, roles, merchant ownership, statuses or commissions; validate at boundaries with Zod and re-check server-side.
- **Security & tenant isolation are correctness requirements**: parameterized SQL, transaction-local `set_config`, RLS policies with guarded casts, non-owner runtime role, Origin checks, httpOnly/SameSite cookies, no secrets in logs.
- **State machines are closed**: only approved transitions; illegal transitions reject clearly and record history; don't improvise answers for open questions (`docs/open-questions.md`), especially `OPEN-SM-4` (late payment for an EXPIRED order).
- **Migrations are hand-reviewed and safe**: no `db push`, resets, or destructive commands without approval; never edit applied migrations.
- **Tests prove behaviour**, including negative and failure paths (concurrent stock competition, idempotent double-submit, webhook replay, cross-tenant access, price snapshots, worker restart recovery). Do not weaken/skip/delete failing tests.
- **Verify before claiming success**: report exact commands run and real results; disclose unverified items.
- **No commits/tags/pushes/PRs** unless explicitly asked; report `git status --short` and changed files at the end.

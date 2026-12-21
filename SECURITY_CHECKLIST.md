# M12 Quality — Security Checklist

## Authentication & Authorization

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| A1 | All state-changing endpoints require authentication | _pending_ | Authorization matrix test (`apps/api/test/authorization-matrix.spec.ts`) |
| A2 | Access token is httpOnly, Secure, SameSite=Lax | _pending_ | E2E auth test (`apps/web/e2e/auth.spec.ts`) |
| A3 | Refresh token is httpOnly, Secure, SameSite=Lax | _pending_ | E2E auth test (`apps/web/e2e/auth.spec.ts`) |
| A4 | Tokens not readable via document.cookie | _pending_ | E2E auth test verifies `document.cookie` excludes token cookies |
| A5 | Refresh rotation with reuse detection revokes token family | _pending_ | Identity module tests |
| A6 | Origin check on state-changing requests | _pending_ | Middleware configuration |
| A7 | Guest cannot access customer endpoints | _pending_ | Authorization matrix test |
| A8 | Customer cannot access admin endpoints | _pending_ | Authorization matrix test |
| A9 | Merchant cannot access other merchant's data | _pending_ | Authorization matrix test |
| A10 | Admin can access all admin endpoints | _pending_ | Authorization matrix test |

## Input Validation

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| V1 | All request bodies validated with Zod schemas | _pending_ | `ZodValidationPipe` on controllers |
| V2 | Query parameters validated (cursor UUID, limit integer bounds) | _pending_ | Controller validation pipes |
| V3 | No client-supplied prices/totals accepted | _pending_ | Checkout test ignores client-supplied totals |
| V4 | UUID format validated for IDs | _pending_ | Zod `z.uuid()` schemas |
| V5 | Money stored as integer minor units (no float) | _pending_ | BIGINT typing in services |

## Row-Level Security (RLS)

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| R1 | Application connects as non-owner role (`markethub_app`) | _pending_ | `.env` / Docker Compose configuration |
| R2 | Migrations run as owner role (`markethub_owner`) | _pending_ | Migration scripts use `MIGRATE_DATABASE_URL` |
| R3 | Every RLS-protected table has `FORCE ROW LEVEL SECURITY` | _pending_ | Migration SQL files |
| R4 | Tenant context set per-transaction via `set_config(name, value, true)` | _pending_ | `TenantContextService` |
| R5 | Merchant-owned tables include `merchant_id` | _pending_ | Prisma schema |
| R6 | Cross-tenant reads blocked (Merchant A cannot read Merchant B) | _pending_ | Authorization matrix test |
| R7 | Legacy `TenantContextService` setters are no-ops outside transactions | _pending_ | `tenant-context.service.ts` deprecated aliases |

## Checkout & Payments

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| C1 | Idempotency-Key required on checkout | _pending_ | Checkout controller validation |
| C2 | Double-submit creates exactly one order | _pending_ | Checkout spec test `double submit with the same key` |
| C3 | Concurrent double-submit creates one order | _pending_ | Checkout spec test `concurrent double submit` |
| C4 | Two buyers one unit: exactly one order | _pending_ | Checkout spec test `two buyers competing` |
| C5 | Insufficient stock rolls back transaction | _pending_ | Checkout spec test `insufficient stock rolls back` |
| C6 | Order items are immutable snapshots | _pending_ | Checkout spec test `order snapshot keeps its price` |
| C7 | Webhook signature and timestamp verified | _pending_ | Payments webhook handler |
| C8 | Duplicate webhook events deduplicated | _pending_ | PaymentEvent unique constraint |
| C9 | Payment state machine: only legal transitions | _pending_ | State machine validation in service |
| C10 | Late success for EXPIRED order → REFUND_REQUIRED if cannot re-reserve | _pending_ | Payments service late-success branch |

## Inventory

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| I1 | `on_hand >= reserved` enforced by CHECK constraint | _pending_ | Migration SQL |
| I2 | `reserved >= 0` enforced by CHECK constraint | _pending_ | Migration SQL |
| I3 | Stock never becomes negative | _pending_ | Conditional UPDATE with `WHERE on_hand - reserved >= q` |
| I4 | Reservation holds stock for 15 minutes | _pending_ | `expiresAt` on reservations |
| I5 | Reservation expiry transitions HELD → EXPIRED | _pending_ | Reservation expiry handler |
| I6 | Stock movements are append-only | _pending_ | Trigger rejects UPDATE/DELETE on StockMovement |
| I7 | Variant rows locked in fixed order to prevent deadlocks | _pending_ | Checkout service locking logic |

## State Machines

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| S1 | Order: PENDING_PAYMENT → PAID → COMPLETED | _pending_ | State machine validation |
| S2 | Order: PENDING_PAYMENT → EXPIRED / CANCELLED / PAYMENT_FAILED | _pending_ | State machine validation |
| S3 | Order: PAID → CANCELLED only while no merchant order shipped | _pending_ | State machine validation |
| S4 | MerchantOrder: PENDING → ACCEPTED → PACKED → SHIPPED → DELIVERED | _pending_ | State machine validation |
| S5 | MerchantOrder: PENDING / ACCEPTED → CANCELLED | _pending_ | State machine validation |
| S6 | Payment: PENDING → SUCCEEDED / FAILED / REFUND_REQUIRED | _pending_ | State machine validation |
| S7 | Reservation: HELD → COMMITTED / RELEASED / EXPIRED | _pending_ | State machine validation |
| S8 | Illegal transitions rejected with domain error (not 404) | _pending_ | `ConflictException` with error codes |

## Infrastructure

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| I1 | Secrets not committed to repository | _pending_ | `.env` files use env injection |
| I2 | Docker images use pinned versions | _pending_ | `docker-compose.yml` |
| I3 | Health and readiness endpoints available | _pending_ | Health module |
| I4 | Graceful shutdown on SIGTERM/SIGINT | _pending_ | `app.enableShutdownHooks()` |
| I5 | Error responses use RFC 9457 problem details | _pending_ | `ProblemDetailsFilter` |
| I6 | Request ID included in error responses | _pending_ | Middleware |

## How to Run

### Authorization Matrix Test (Backend)
```bash
cd apps/api
DATABASE_URL=postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub \
  ACCESS_TOKEN_SECRET=test-secret \
  pnpm test authorization-matrix.spec.ts
```

### k6 Load Test
```bash
cd load-tests
k6 run checkout-load-test.js
```

### Playwright E2E Tests
```bash
cd apps/web
pnpm test:e2e
```

### Accessibility Tests
```bash
cd apps/web
pnpm test:e2e accessibility.spec.ts
```

### All Quality Tests
```bash
pnpm test          # API unit tests
pnpm --filter @markethub/web test  # Web unit tests
pnpm --filter @markethub/web test:e2e  # Playwright E2E
```

## Remediation

Items marked `_pending_` require manual verification against the deployed environment. Update this checklist as each item is verified.
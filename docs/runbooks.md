# MarketHub Runbooks (M14)

Operational procedures for the states a human actually gets paged — or called — about.
Metric names are the M13 series from ADR-0011; dashboards live in Grafana
(“MarketHub — Checkout & API”, provisioned from `infra/observability/grafana/dashboards/checkout.json`).

## 1. "Checkout looks broken / slow" — read the dashboard top-down

1. **Is anything deployed?** `up{job=~"markethub-.*"}` panel + `curl localhost:18080/api/health/ready`.
   API down → check `docker logs` / process manager; readiness failing on `database`/`redis`
   means the dependency, not the API, is down (liveness may still be `ok`).
2. **Errors or slowness?** `http_requests_total{status_code=~"5.."}` by route, then
   HTTP p95 by route. A 5xx spike on `/api/v1/checkout` with flat `checkout_attempts_total`
   means failures *before* the business counter (auth, validation, DB) — check API logs by
   `requestId` (also in problem-details responses).
3. **Attempts happening but no orders?** `checkout_attempts_total{outcome="failure"}` rising
   while `orders_created_total` is flat: insufficient stock (`…/cart`), stale cart, or merchant
   suspended. The transaction rolled back — no partial order exists, by design. Customer-visible
   message is in the RFC 9457 `detail`.
4. **Trace it end-to-end.** With `OTEL_ENABLED=true`, find the traceid for the checkout span;
   its child should appear in the worker as the outbox CONSUMER span (`outbox ORDER_PLACED`).
   Trace present in API but absent in worker → relay/queue problem, go to §2.
   No traces at all → collector down or `OTEL_ENABLED` unset in that process (ADR-0011; traces
   are opt-in and never break the app).

## 2. Worker stopped, stuck, or outbox backlog growing

Symptoms: orders exist but no emails/notifications; `outbox_events_published_total` flat while
unpublished rows accumulate; `worker_jobs_processed_total` flat.

1. Restarting the worker is safe and expected: committed outbox rows are claimed with
   `FOR UPDATE SKIP LOCKED`, published only after a successful enqueue, and BullMQ jobs are
   idempotent — work resumes without duplicate business effects (proof 7). Do **not** mark
   rows published by hand.
2. `outbox_events_failed_total{type}` rising = enqueue failures (usually Redis). Fix Redis;
   the relay retries until `attempts >= 5`, then the row needs the replay path below.
3. Dead-lettered events (`dead_letter = true`): inspect the payload, fix the cause, then reset
   `attempts = 0, dead_letter = false` for that row (owner role) and let the relay republish.
   Unknown event types are dead-lettered immediately by design — that means a code/config
   mismatch between API and worker versions; deploy matching builds.
4. Reservation expiry is a BullMQ repeatable job in the same worker; a long-stopped worker
   means HELD reservations pass `expires_at` and expire on the next run (stock is released,
   orders stay `PENDING_PAYMENT` until payment/expiry flow handles them — see state machines).

## 3. Payment incidents

1. **Webhook failing signature checks:** verify `PAYMENT_WEBHOOK_SECRET` matches the provider
   config and the raw-body path is intact (signature is over exact bytes). Replays are safe:
   `PaymentEvent` uniqueness + payment-row lock mean a duplicate returns 200 with no second effect.
2. **`REFUND_REQUIRED` payments:** a late success arrived for an EXPIRED order and stock could
   not be re-reserved. This is the documented branch — refund via the provider, then reconcile
   manually. The opposite branch (re-reserve succeeds → order `PAID`) is **blocked by OPEN-SM-4**
   and must not be improvised in ops or code.
3. **Payment stuck `PENDING` with no event:** provider initiation happens after checkout commit;
   a crash in between is OPEN-PAY-6 (logged loudly as such). Reconcile against the provider by
   idempotency key before touching state.

## 4. Tenant-isolation scare ("merchant saw another shop's data")

Treat as a security incident, not a bug report. RLS failures are silent (rows simply absent),
so first check *how* the app connected: runtime must use the non-owner `markethub_app` role
(`DATABASE_URL`), migrations the owner (`MIGRATE_DATABASE_URL`). If the API ever ran as owner,
RLS was bypassed for that process's lifetime — rotate credentials, review audit logs
(`AuditLog` rows carry actor/request ids), and re-run the authorization-matrix suite
(`apps/api/test/authorization-matrix.spec.ts`) against staging before re-opening traffic.

## 5. Deploy / rollback (single-host compose, ADR-0012)

1. Back up Postgres (`pg_dump` as owner) and confirm disk space for the new images.
2. `git pull`, build: `docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml --profile core --profile observability build`
3. Apply migrations as owner: `DATABASE_URL=$MIGRATE_DATABASE_URL pnpm --filter @markethub/api prisma:migrate:deploy`
   (never `db push`/reset; migrations are additive-by-convention — see `AGENTS.md` §7).
4. Roll out: `… up -d --build`, then verify `curl $APP_ORIGIN/api/health/ready`, place a test
   order through the fake provider, and watch the Grafana checkout panels for one scrape cycle.
5. Rollback = redeploy the previous image tags (`docker compose … up -d` with the old build);
   because migrations are backward-compatible by convention, code rollback does not need a
   schema rollback. If a migration was *not* backward-compatible, stop — that is a data
   incident, follow §4's escalation instead.

## 6. Secrets rotation

Access/refresh/webhook/S3 secrets live only in env (`.env` on the host, never in git — the
`production` config schema rejects dev defaults). Rotating `ACCESS_TOKEN_SECRET` invalidates
access tokens (10-min lifetime, users silently refresh); rotating `REFRESH_TOKEN_SECRET`
forces re-login for everyone with a live refresh token; rotating `PAYMENT_WEBHOOK_SECRET`
must be coordinated with the provider. After any rotation, restart API **and** worker (both
load config at boot) and confirm readiness.

## 7. Observability stack itself is down

Prometheus/Grafana/collector are expendable: the application keeps serving with tracing
metrics buffered/dropped. Restart the `observability` profile; expect a gap in series and
(collector restart) lost in-flight spans. If Grafana provisioning looks stale after editing
`infra/observability/**`, restart the grafana container — file provisioning re-reads on boot.

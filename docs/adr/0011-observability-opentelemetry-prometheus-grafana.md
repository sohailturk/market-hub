# ADR-0011: Observability — OpenTelemetry traces, Prometheus metrics, Grafana checkout dashboard

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Stack (pinned choices)" lists `prom-client` and `OpenTelemetry`; "Roadmap" M13: "OpenTelemetry traces from API to worker, Prometheus metrics, a Grafana checkout dashboard"). Implemented in M13. Recorded 2026-12-19.

**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Roadmap" (M13), § "Checkout flow"; `AGENTS.md` §11–§13; ADR-0006 (outbox).

## Context

MarketHub's failures are distributed across two processes and a database-backed queue: a checkout can be slow in the API, an outbox event can fail to publish, a BullMQ job can retry or dead-letter, and a webhook can arrive late. Logs with request ids (M1) show *what* one process saw, but not whether checkout latency is rising, whether the worker is keeping up, or whether the span that started at `POST /checkout` is the one that processed the resulting `ORDER_PLACED` job. M13 requires traces that follow work from API to worker, Prometheus metrics, and a Grafana checkout dashboard.

## Decision

1. **Traces (OpenTelemetry, OTLP/HTTP).** API, worker and web each start an OTel `NodeSDK` (opt-in via `OTEL_ENABLED`, endpoint `OTEL_EXPORTER_OTLP_ENDPOINT`, default `http://localhost:4318/v1/traces`) before Nest/Next bootstrap so auto-instrumentation patches HTTP/DB/Redis/BullMQ early. Service names: `markethub-api`, `markethub-worker`, `markethub-web` (overridable with `OTEL_SERVICE_NAME`). Tracing failure is logged and non-fatal.
2. **API → worker propagation via the outbox.** Checkout writes the active span's W3C `traceparent` into the existing `OutboxEvent.trace_context` JSON (alongside the pre-M13 `requestId`, which stays for backwards compatibility). The worker's outbox handler extracts it and runs handling inside a `CONSUMER` span parented to the API span. No new column, no schema change.
3. **Metrics (prom-client).** API: `http_requests_total` / `http_request_duration_seconds` (route *templates* only, never raw ids), `checkout_attempts_total{outcome}`, `checkout_duration_seconds{outcome}`, `orders_created_total{currency}`, plus Node defaults. Worker: `worker_jobs_processed_total{queue,outcome}`, `worker_job_duration_seconds{queue}`, `outbox_events_published_total{type}`, `outbox_events_failed_total{type}`, plus defaults.
4. **Exposure.** API: `GET /metrics` (outside `/api/v1`, like `/health`). Worker (no HTTP API): a scrape-only server on `METRICS_PORT` (default 9464) serving `/metrics` and `/health`. Neither is proxied by Nginx: Prometheus scrapes them inside the deployment network. `/metrics` carries no auth and no secrets — the network boundary is the trust boundary.
5. **Collector & dashboard.** `infra/observability/` provides an OTel Collector (OTLP in, debug exporter out — swap for Tempo/Jaeger by config), Prometheus scrape config (`api:3001`/`host.docker.internal:3001`, `worker:9464`), and a provisioned Grafana datasource + checkout dashboard (attempts by outcome, orders created, checkout p95, HTTP 5xx by route, HTTP p95, worker jobs, outbox published/failed, target health). All under the existing `observability` Compose profile.
6. **Frontend.** Next.js server instrumentation (`apps/web/instrumentation.ts`, per the installed Next 16.5 OpenTelemetry guide) registers the same SDK shape on the Node runtime only. Operators get a read-only Admin page at `/admin/observability` showing `/api/health` and `/api/health/ready` plus links to Grafana/Prometheus; the browser never receives raw `/metrics`.

## Alternatives considered

- **Traces only in the API.** Rejected: the failure modes that matter (relay stalls, job retries, dead letters) live in the worker.
- **A new `traceparent` column on `OutboxEvent`.** Rejected: `trace_context` JSONB already exists for exactly this (M9 schema), and the worker already forwards it into BullMQ jobs.
- **Exposing `/metrics` through Nginx behind admin auth.** Rejected: Prometheus scraping through the public origin adds an auth/cookie surface for zero benefit; scrape traffic belongs inside the deployment network.
- **Vendor APM/agent.** Rejected: the pinned stack names OpenTelemetry + prom-client; OTLP keeps the collector/backend swappable by env.

## Consequences and trade-offs

- One trace now spans checkout → outbox → BullMQ → worker handler; a stuck relay shows up as missing child spans plus flat `outbox_events_failed_total`.
- Metric cardinality is bounded by construction (route templates, fixed label enums, currencies). Adding a label with unbounded values (order ids, user ids) would break that — do not.
- Tracing is off unless `OTEL_ENABLED=true`; production overlay turns it on (ADR-0012). With it off, `trace_context` simply carries no `traceparent` and behaviour is identical to pre-M13.
- The debug exporter is for local inspection only; production needs a real trace backend behind the same OTLP endpoint (env-only swap).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-OBS-1 | Which trace backend (Tempo/Jaeger/etc.) and retention for real deployments? | The collector's debug exporter drops spans after logging; production needs queryable storage. |
| OPEN-OBS-2 | Alert thresholds and paging policy on the dashboard series? | Series exist; who gets woken, and when, is an operations decision, not code. |

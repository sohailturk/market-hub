# MarketHub Demo Video — Script & Shot List (M14)

> Status: script only. No recording exists in this repository yet — producing the video is a
> human step (`docs/case-study.md` "Evidence" is explicit about this). Target length 5–7 min.
> Record at 1080p, browser zoom 150%, terminal font large. Narration cues in *italics*.

## 0. Cold open (0:00–0:20) — terminal

```bash
docker compose -f infra/docker-compose.yml --profile core --profile observability up -d
curl -s localhost:18080/api/health/ready | head -c 200
```

*“One origin, one command. Everything you are about to see — checkout, payments, background
jobs, metrics — runs locally. Watch the readiness check: Postgres and Redis, both up.”*

## 1. The storefront & a merchant (0:20–1:20) — browser, http://localhost:18080

1. Register as a customer; verify the email in Mailpit (http://localhost:8025).
2. Apply to become a merchant; approve it as Admin; create a product with two variants,
   add stock.
3. *“Prices live on the server. The browser can ask for anything — the API recomputes
   everything.”*

## 2. The race: two buyers, one unit (1:20–2:40) — two browser windows / API calls

1. Set stock to 1. Add to cart as customer A and customer B; check out simultaneously
   (second terminal: `curl` with each user's cookie, or two profiles).
2. One succeeds, the other gets “Not enough stock” — and **no order exists** for the loser.
3. Show the DB: one `Order`, one HELD reservation summing to the single unit.
   *“The conditional update is the whole trick: reserved = reserved + q WHERE
   on_hand - reserved >= q. Zero rows updated, whole transaction rolls back.”*

## 3. Double-click & replayed webhook (2:40–3:40)

1. Double-submit checkout with the same `Idempotency-Key` (DevTools → replay the POST):
   one order, one payment.
2. Replay the fake provider's success webhook twice: first → `PAID`, second → HTTP 200, no
   duplicate effect. Show `PaymentEvent` uniqueness.
3. *“Append-only stock movements explain every unit: SALE on payment, RELEASE/EXPIRE on
   timeout.”*

## 4. Tenant isolation (3:40–4:30)

1. As merchant B, call merchant A's order/product endpoints directly (curl): 403/404.
2. Show the RLS line in psql: `FORCE ROW LEVEL SECURITY`, and that the app role is not owner.
3. *“Even if I delete the WHERE clause in the app, Postgres still says no.”*

## 5. Kill the worker (4:30–5:20)

1. Stop the worker container. Place + pay an order. No email/notification yet — show the
   unpublished outbox row.
2. Start the worker. Email lands in Mailpit, notification appears. One effect, exactly once.
3. *“Committed work in Postgres is never lost; the relay claims with SKIP LOCKED and only
   marks published after enqueue.”*

## 6. Observability payoff (5:20–6:20) — Grafana http://localhost:3002, Admin → Observability

1. `/admin/observability` in the shop UI: liveness/readiness green.
2. Grafana checkout dashboard: your demo order just moved `orders_created_total`; checkout
   p95 panel; worker jobs panel.
3. Collector logs: one trace — API checkout span → worker `outbox ORDER_PLACED` consumer span,
   same trace id.
4. *“When checkout slows down at 2 a.m., this is the first screen you open — see runbooks.md.”*

## 7. Close (6:20–7:00) — README on screen

*“MarketHub: never sell the same unit twice, never lose an order, never leak a tenant.
ADRs 0001–0012 explain every decision — including the one contradiction, OPEN-SM-4, that we
documented instead of inventing an answer to.”* End card: repo URL + `pnpm test` green.

# ADR-0010: Nginx single-origin deployment

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Infrastructure", "Auth", M1) and `AGENTS.md` §12. Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)" (Infrastructure), § "Auth", § "Roadmap" (M1, M11); `docs/prd.md` § 5; `docs/user-stories.md` US-02, US-20; `AGENTS.md` § 12.
**Related open questions:** none of the `OPEN-SM-*` items apply. This decision constrains transport, not state transitions.

## Context

The web app and the API must appear as one origin. The session model requires it: both tokens are set as httpOnly cookies with `SameSite=Lax`, and the Origin check on state-changing requests compares against an approved origin (US-02, ADR-0004). Splitting the web app and API onto different hosts would make cookies cross-site, weaken the SameSite protection, and add CORS credential handling that the design does not have anywhere in its sources.

The sources pin one entrypoint: "Nginx as the single origin and cache" (mentor prompt § Infrastructure), "one origin through Nginx (web at `/`, API at `/api`)" (§ Auth), and the walking skeleton explicitly ends with "a Next.js page that calls the API through Nginx on one origin" (M1). `AGENTS.md` §12 restates "API and web share one origin through Nginx: web at `/`, API at `/api`" and the REST prefix `/api/v1`.

The same proxy is later responsible for caching ("Redis and Next.js tagged caching, Nginx caching, stampede protection", M11) and must carry Server-Sent Events for merchant notifications (US-20).

## Decision

1. Nginx is the **only public entrypoint** for the product. The browser never talks to the API process directly.
2. Path routing: `/` is served by the Next.js web app; `/api` (with the REST contract under `/api/v1`) is proxied to the NestJS API.
3. Because the page and the API share an origin, cookies are same-origin: httpOnly, `SameSite=Lax`, `Secure` in production. No CORS configuration is part of the design.
4. Origin validation: State-changing requests must compare the browser-supplied Origin against a configured canonical application origin. The expected origin must not be derived from request-supplied Host or X-Forwarded-Host headers. Forwarded headers are trusted only when received through the configured trusted proxy.
5. Request correlation is preserved end to end: the request id used in logs and RFC 9457 problem details must survive the proxy hop.
6. Caching is a proxy responsibility, introduced in its own milestone (M11) on top of this routing, not a replacement for application caching.
7. Local development exercises the same path: the web app calls the API through Nginx on one origin, so cookie and Origin behaviour is tested where it actually runs.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Separate hosts or subdomains for web and API.** Rejected: `SameSite=Lax` cookies would not be sent on cross-site API calls, and the design would need CORS with credentials, which the sources do not include.
- **Serving the API and web from one application process.** Rejected: the runtime is two processes with a Next.js web app and a NestJS API (ADR-0001); the proxy is what unifies them at the edge.
- **Calling the API directly from the browser in development.** Rejected: it exercises a different cookie and Origin configuration from production, hiding exactly the failures the design cares about.
- **A managed CDN or edge platform in V1.** Not ruled out forever, but not the pinned deployment and not needed for V1 scope.
- **No proxy caching, application caches only.** That is the pre-M11 state; caching is added to the proxy in M11 as specified.

## Consequences and trade-offs

**Benefits**

- Cookies work without CORS, and the `SameSite=Lax` protection plus the Origin check remain meaningful.
- One TLS endpoint, one cache point and one place to apply security headers and request-size limits.
- The deployment story matches the port-and-adapter idea: swapping a backend service does not change the public origin.

**Costs and constraints**

- Nginx becomes a critical-path component and a single point of failure unless it is redundant. Nothing in the sources describes a highly available proxy tier.
- The proxy must forward enough information for correct behaviour: the real client address (for per-IP rate limiting and `AuditLog.ip`), the original scheme and host (for the Origin comparison), and the request id (for logs and problem details). Misconfiguration here fails silently in security-relevant ways (OPEN-NGINX-1).
- Server-Sent Events must not be buffered or timed out by the proxy. A default buffering configuration would make notifications appear broken (US-20; OPEN-NGINX-2).
- Caching at the proxy in M11 interacts with authentication and personalisation: a shared cache must never serve one user's authenticated response to another. Cache rules and invalidation ownership are not specified (OPEN-NGINX-3).
- Path routing must keep `/api/v1` distinct from web routes; a catch-all rewrite would shadow the API contract.
- If the API port is reachable directly on the network, the single-origin assumption is bypassable, including the Origin check. Network exposure must be restricted (OPEN-NGINX-4).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-NGINX-1 | Where is TLS terminated, and how are `X-Forwarded-For`, `X-Forwarded-Proto`, host and request id configured and trusted? | Per-IP rate limiting, the Origin check and audit `ip` all depend on it, and a wrong trusted-proxy setting is a security bug. |
| OPEN-NGINX-2 | What proxy configuration is required for Server-Sent Events (buffering off, read timeout, connection limits)? | Default buffering breaks real-time notifications (US-20). |
| OPEN-NGINX-3 | Which responses may Nginx cache in M11, and how is authenticated or personalised content excluded? | A shared cache leaking one user's response to another would be a serious incident. |
| OPEN-NGINX-4 | What prevents direct access to the API port from outside the proxy? | The Origin check and single-origin cookie model assume the proxy is the only path in. |
| OPEN-NGINX-5 | What are the proxy timeouts, body size limits and header size limits? | They bound slow-client and oversized-request abuse at the edge, and they interact with uploads and long-lived connections. |

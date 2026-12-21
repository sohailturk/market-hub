# ADR-0004: Short-lived access JWT plus rotating opaque refresh tokens

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Auth") and `docs/prd.md` §4. Recorded in M0.

**Decision update:** on 2026-12-16 the human project owner approved decisions for OPEN-AUTH-1 to OPEN-AUTH-5. They are integrated in the Decision section below and tagged `AUTH-1` to `AUTH-5`. `AUTH-2` is approved only for client coordination and the grace-window duration; the precise server-side grace and replay mechanism is explicitly not approved and remains open.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Auth", § "Stack (pinned choices)", § "Entities and key fields"; `docs/prd.md` § 4-§ 5; `docs/user-stories.md` US-02, US-03, US-04; `docs/erd.md` § "Identity and access"; `AGENTS.md` § 8.
**Related open questions:** OPEN-SM-1 (who may cancel an order — the cancellation actor is resolved from this identity model).

## Context

Sessions are cookie-based and the browser must never hold a token that JavaScript can read: "httpOnly, Secure, SameSite=Lax cookies" (mentor prompt § Auth). The session has two parts with different lifetimes and different revocation needs:

- an **access** credential, presented on every request and therefore needing to be cheap to verify;
- a **refresh** credential, presented rarely and needing to be revocable, and detectable if stolen.

The sources fix the shape: "short-lived access token and an opaque rotating refresh token whose hash is stored, with reuse detection that revokes the whole token family" plus "Origin check on state-changing requests". The ERD models `RefreshToken` with `user_id`, `family_id`, `token_hash`, `expires_at`, `rotated_at`, `revoked_at`, `user_agent` and `ip`. US-03 requires that a presented but already-rotated token revokes the entire family, and that revoked or expired tokens are rejected. US-01 and US-04 add Argon2id password hashing and single-use, hashed, expiring `VERIFY_EMAIL` and `RESET_PASSWORD` tokens, which are deliberately separate from `RefreshToken`.

Passwords and tokens are secrets: they must not be logged, and only hashes are stored (US-01, US-02; `AGENTS.md` §8).

## Decision

1. **Access token:** a short-lived JWT, signed by the API using `@nestjs/jwt`, delivered as an httpOnly cookie. **AUTH-1 (approved 2026-12-16): the lifetime is 10 minutes.**
2. **Refresh token:** an opaque, randomly generated value, never a JWT. **AUTH-1 (approved 2026-12-16): the lifetime is 7 days.** Only a hash is stored, in `RefreshToken.token_hash`. **AUTH-3 (approved 2026-12-16): that hash is an unsalted SHA-256 digest; the token is generated with a cryptographically secure random generator with at least 256 bits of entropy; the raw token is never stored in the database.** The plaintext exists only in the cookie.
3. **Cookies:** both are httpOnly, `SameSite=Lax`, and `Secure` in production. Tokens are not exposed to browser scripts and are not stored in `localStorage`.
4. **Rotation:** each successful refresh issues a new refresh token in the same `family_id`, marks the presented row `rotated_at`, and returns both a new access token and the new refresh token (US-03). **AUTH-2 (approved 2026-12-16, partial): the client must use single-flight coordination so that concurrent requests share one refresh operation instead of racing, and a 5-second concurrency grace window applies. The precise server-side grace-window and replay-handling mechanism is not approved** — how the window is represented server-side, what the server does with a replay inside it, and what happens to a replay outside it must be decided in a separate approved decision before this rotation is implemented.
5. **Reuse detection:** presenting a token whose `rotated_at` is set revokes the entire token family; every later token from that family is rejected (US-03). How this rule interacts with the approved 5-second grace window of Decision 4 is part of the unresolved server-side mechanism in OPEN-AUTH-2; it must not be implemented from a guess.
6. **Rejection paths:** a revoked or expired refresh token yields no new session. Invalid credentials yield RFC 9457 problem details with a request id and no cookies (US-02).
7. Origin check: All state-changing requests are rejected unless the Origin header matches the approved application origin. This check applies to authenticated and unauthenticated state-changing requests, including login and other session-related operations. It is used alongside SameSite=Lax as the approved CSRF mitigation.
8. **Password storage:** Argon2id only. Single-use email and reset tokens are stored as hashes with an expiry and a used timestamp, in `UserToken`, separate from refresh tokens. **AUTH-3 (approved 2026-12-16): these single-use tokens follow the same rule as the refresh token — unsalted SHA-256, at least 256 bits of CSPRNG entropy, raw value never stored.**
9. **Rate limiting:** repeated failed logins and repeated reset requests are rate limited (US-02, US-04).
10. **Absolute session lifetime:** **AUTH-1 (approved 2026-12-16).** A session lasts at most 30 days from the moment it starts. Refreshing issues a new refresh token but must not extend the absolute lifetime; when it is reached, refresh fails and the session ends.
11. **Logout:** **AUTH-4 (approved 2026-12-16).** Logout revokes only the token family of the refresh token presented with the request. It does not revoke the user's other sessions or other token families. Revoking all families for a user at once is not approved.
12. **Access-token claims:** **AUTH-5 (approved 2026-12-16).** The access JWT carries `sub` and `platform_role`, where `platform_role` is either `CUSTOMER` or `ADMIN`. Merchant permissions and merchant-specific authorization are resolved server-side from database records and are never taken from JWT claims. No other claim is approved by this ADR.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Opaque access tokens backed by a session store.** Gives immediate revocation, but adds a lookup on every request and is not the pinned choice ("short-lived access token").
- **Long-lived access JWT with no refresh token.** Rejected: no revocation path, and a stolen token stays valid for its whole lifetime.
- **Non-rotating refresh token.** Rejected explicitly: US-03 requires rotation and reuse detection.
- **Refresh token stored in plaintext, or in a readable cookie or `localStorage`.** Rejected: only hashes are stored, and cookies are httpOnly.
- **JWT refresh tokens.** Rejected: an opaque token is required, and a JWT cannot be revoked without server state anyway.
- **Bearer tokens in an `Authorization` header with CORS.** Rejected: the pinned model is httpOnly cookies on one origin through Nginx (ADR-0010).

## Consequences and trade-offs

**Benefits**

- Access verification is stateless and cheap; the refresh path is the only one that touches the token table.
- Theft of a refresh token is detectable: reuse revokes the whole family and cuts the attacker off on the next refresh.
- Because tokens live in httpOnly cookies on a single origin, no token is reachable by script and no CORS credential handling is needed.

**Costs and constraints**

- An access token cannot be revoked before it expires. Logout, password reset and reuse detection only take effect at the next refresh; the residual exposure is the approved 10-minute access-token lifetime (AUTH-1).
- Rotation requires a write per refresh, and concurrent refreshes are a hard case: two tabs refreshing at once can make the second presentation look like reuse and revoke a legitimate family. AUTH-2 approves client single-flight coordination and a 5-second grace window, but the server-side mechanism is still undecided (OPEN-AUTH-2), so rotation cannot be implemented yet.
- Refresh and single-use tokens use unsalted SHA-256 (AUTH-3). Dropping the salt is safe only because these are unguessable high-entropy random values rather than user-chosen secrets; it also means the stored digest is a direct fingerprint of the token, so raw tokens must never be logged.
- Logout ends only the presented token family (AUTH-4). No "sign out on all devices" operation is approved, so a session on another device survives a logout performed elsewhere until it expires or is revoked by reuse detection.
- Because `platform_role` is a JWT claim (AUTH-5), a role change takes effect when the next access token is issued and can lag by up to the 10-minute access-token lifetime.
- The 30-day absolute session lifetime (AUTH-1) bounds how long a session can live even with continuous activity; refreshing cannot extend it.
- The session model is per-browser-instance in practice: `user_agent` and `ip` are stored, but the sources do not define a session list, per-device revocation UI, or idle timeout.
- Cookie-based auth makes the Origin check and `SameSite` policy load-bearing. A missing Origin check is a real vulnerability, not a nicety, so it must be tested as a negative case.
- An admin and a customer share the same session mechanism; platform role comes from `User.platform_role` (`CUSTOMER` or `ADMIN`) and travels in the access token as the `platform_role` claim (AUTH-5), while merchant authority never comes from the token.

## Open items

OPEN-AUTH-1 to OPEN-AUTH-5 were decided by the human project owner on 2026-12-16 and are recorded in the Decision section above. The rows are kept for history; OPEN-AUTH-2 is closed only at the client-coordination level and its server-side mechanism is still open.

| ID | Question | Why it matters | Status on 2026-12-16 |
|---|---|---|---|---|
| OPEN-AUTH-1 | What are the access-token and refresh-token lifetimes, and is there an absolute session lifetime? | "Short-lived" is not a number; both the security window and the refresh rate depend on it. | Resolved — AUTH-1: access 10 minutes, refresh 7 days, absolute session 30 days that refresh cannot extend (Decision 1, 2, 10). |
| OPEN-AUTH-2 | How are concurrent refresh requests from the same client handled without a false reuse detection? | Parallel tabs are normal user behaviour, and a naive implementation revokes legitimate sessions. | Partially resolved — AUTH-2: client single-flight coordination and a 5-second grace window are approved (Decision 4); the server-side grace/replay mechanism is still open and blocks rotation. |
| OPEN-AUTH-3 | Which hash function is used for refresh tokens and single-use tokens, and is it salted? | Only "hash" is specified; the choice determines whether a database leak is usable. | Resolved — AUTH-3: unsalted SHA-256, at least 256 bits of CSPRNG entropy, raw tokens never stored (Decision 2, 8). |
| OPEN-AUTH-4 | What does logout do — revoke the presented family only, or all families for the user? | The roadmap lists logout, but the revocation semantics are not specified. | Resolved — AUTH-4: revoke the presented family only (Decision 11). |
| OPEN-AUTH-5 | Which claims does the access JWT carry, and is `platform_role` one of them? | It determines whether a role change takes effect immediately or only after the next refresh. | Resolved — AUTH-5: `sub` and `platform_role` only; merchant authorization is resolved server-side, never from claims (Decision 12). |
| OPEN-SM-1 | Who may cancel an `Order` in `PENDING_PAYMENT` and in `PAID`? | The actor is resolved from this identity model; the cancellation rule cannot be enforced without knowing the actor. | Open. |

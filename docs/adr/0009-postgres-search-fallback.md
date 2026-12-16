# ADR-0009: PostgreSQL search fallback behind `SearchPort`

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Ports and adapters", "Infrastructure", M11) and `docs/prd.md` §4. Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Ports and adapters", § "Roadmap" (M11), § "Proofs"; `docs/prd.md` § 4, § 8; `docs/user-stories.md` US-07, US-08; `AGENTS.md` § 6.
**Related open questions:** none of the `OPEN-SM-*` items apply. Search has no state machine in `docs/state-machines.md`.

## Context

Guests must be able to find products across shops, with results paginated as `items` plus `nextCursor` (US-07, US-08). Two backends are named: PostgreSQL full-text search and Elasticsearch, with Elasticsearch "added late behind a SearchPort with PostgreSQL full-text as fallback" (mentor prompt § Infrastructure) and "PostgreSQL full-text first, SearchPort, Elasticsearch indexing through the outbox with alias reindexing, facets and autocomplete, automatic fallback" (M11).

The hard requirement is availability under partial failure: "Given Elasticsearch is stopped, when the same search is executed, then results are still returned from PostgreSQL full-text search" (US-08), restated as a success criterion — "search still works with Elasticsearch stopped" (PRD §8, proof 6). A second requirement is that callers are independent of the backend: "the call goes through `SearchPort` so the backend can be swapped without changing callers" (US-08). Results must remain merchant-scoped (US-08), which interacts with tenancy (ADR-0003).

The roadmap places search in M11, so Elasticsearch is not part of the early milestones. PostgreSQL full-text is the baseline that must exist first.

## Decision

1. `SearchPort` is the only search API used by the catalog and storefront modules. Callers do not talk to PostgreSQL text search or Elasticsearch directly.
2. The baseline implementation is **PostgreSQL full-text search**, so search works before Elasticsearch exists and continues to work when Elasticsearch is unavailable.
3. Elasticsearch is added in its planned milestone behind the same port, with indexing driven by the transactional outbox (ADR-0006) and an alias-based reindex strategy.
4. Automatic fallback: If Elasticsearch is unavailable, times out, or is not configured, SearchPort serves results from PostgreSQL full-text search. Do not silently fall back for query-validation errors, authorization failures, or other application errors. Fallback trigger conditions and timeout thresholds remain implementation decisions (OPEN-SEARCH-3).
5. Search responses use cursor pagination with `items` and `nextCursor`, like other list endpoints (US-07, US-08), and every item stays scoped to its merchant.
6. Both backends return the same response shape through the port, so switching backends does not change the API contract.
7. Indexing is asynchronous. A product change becomes searchable after the outbox event is relayed, not synchronously with the write.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Elasticsearch only.** Rejected: it fails the availability requirement outright, since search must work when Elasticsearch is stopped.
- **PostgreSQL only, no port.** Rejected: the port is pinned, and the roadmap requires the Elasticsearch backend to be swappable without touching callers.
- **Direct Elasticsearch calls from catalog code.** Rejected: breaks the swap requirement and makes fallback a cross-cutting concern in every caller.
- **Synchronous indexing inside the product write.** Rejected: it couples catalogue writes to search availability, which is exactly the coupling the fallback is meant to remove.
- **A third-party hosted search service.** Rejected: not the pinned stack, and it would add a provider the V1 scope does not cover.

## Consequences and trade-offs

**Benefits**

- Search availability is decoupled from Elasticsearch: a stopped or broken search cluster degrades relevance, not the feature.
- PostgreSQL full-text is one fewer service to run in the early milestones, which matches the roadmap order.
- Callers are stable across the backend swap.

**Costs and constraints**

- Two backends mean two ranking behaviours and two sets of query semantics. The same query can return different ordering or different results depending on which backend served it. The sources do not require parity (OPEN-SEARCH-1).
- Cursor pagination must be stable under a changing index. A cursor produced by one backend may not be meaningful to the other, so cursor semantics must be defined per backend (OPEN-SEARCH-2).
- Fallback is easy to over-trigger. A slow Elasticsearch that is still correct would be bypassed if the timeout is aggressive; the trigger conditions and timeouts are not specified (OPEN-SEARCH-3).
- Dual indexing costs work and storage, and the PostgreSQL index must be maintained even when Elasticsearch is the active backend, otherwise fallback returns stale results.
- Eventual consistency: a newly created product is not immediately findable. Acceptable for the domain, but it must be documented and tested.
- The port must stay small enough to implement well on both backends without leaking Elasticsearch-specific features (facets, analyzers) into the shared contract (OPEN-SEARCH-4).
- Search results are cross-tenant by design, so the query must not rely on tenant-scoped RLS context and must still return each product's own merchant scope (US-08; OPEN-RLS-2 in ADR-0003).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-SEARCH-1 | Must the two backends return comparable relevance, or is fallback allowed to be noticeably worse? | It determines whether PostgreSQL needs ranking work comparable to Elasticsearch, and what "the same search" means in US-08. |
| OPEN-SEARCH-2 | Are cursors portable between backends, and what tie-breaker makes pagination stable? | A cursor issued before a fallback may be replayed against the other backend. |
| OPEN-SEARCH-3 | What exactly triggers fallback — connection error, timeout, error rate — and with what timeout and retry policy? | Too eager a threshold causes silent quality loss; too lazy a one breaks the availability requirement. |
| OPEN-SEARCH-4 | Which fields are searchable, and are facets and autocomplete part of the shared port contract or an Elasticsearch-only extension? | Facets and autocomplete are named in M11 but cannot be served by a pure full-text fallback without design. |
| OPEN-SEARCH-5 | How is the PostgreSQL full-text index defined (generated column, index type, ranking weights), and how does `Product.search_version` drive reindexing? | The ERD names the field but not its semantics, and the fallback depends on the index being correct. |

# ADR-0012: Hardened container images and production deployment by environment-variable adapter swap

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Roadmap" M13: "hardened Docker images, complete CI, automated dependency updates"; M14: "an optional deployment by swapping adapters through environment variables"). Implemented in M13/M14. Recorded 2026-12-19.

**Sources:** `markethub-mentor-prompt.md` § "Roadmap" (M13, M14), § "Stack (pinned choices)" (ports and adapters); `AGENTS.md` §5, §7, §14; ADR-0007, ADR-0008, ADR-0009, ADR-0010, ADR-0011.

## Context

Before M13 the only image was `infra/Dockerfile.worker`, and it did not run: the runner copied `node_modules` without the workspace packages, so `@markethub/config` was missing at runtime (verified by building and starting the image). The API and web had no images at all; in development both run on the host and Nginx reaches them via `host.docker.internal`. M14 asks for an optional real deployment where swapping providers (fake payments → real, SeaweedFS → S3, Mailpit → SMTP, local collector → hosted backend) is configuration, not code.

## Decision

1. **One hardened multi-stage Dockerfile per runtime** (`infra/Dockerfile.api`, `Dockerfile.worker`, `Dockerfile.web`): pinned `node:24-alpine`, filtered `pnpm install --frozen-lockfile`, workspace packages (`config`, then `contracts`) built before the app, `pnpm prune --prod` for API/worker, Next.js `output: 'standalone'` for web. Runners copy only runtime artefacts (`dist`, pruned `node_modules`, `prisma/`, package manifests needed for workspace resolution), run as the unprivileged `node` user, carry a `HEALTHCHECK` (`/health` for API, `/health` on the worker metrics port, `/` for web), and start Node as PID 1 so SIGTERM reaches the graceful-shutdown hooks.
2. **`.dockerignore`** excludes `node_modules`, `.next`, `dist`, `.git` and `.env` from the build context, so host artefacts and secrets never leak into images and builds are reproducible from source.
3. **Production overlay** `infra/docker-compose.prod.yml` (used *in addition to* the base compose file): builds the three images, points Nginx at compose service names (`nginx.prod.conf`, adds `X-Content-Type-Options`/`X-Frame-Options`/`Referrer-Policy`), puts Redis behind a password, drops all capabilities with `no-new-privileges`, and fails closed — every secret is `${VAR:?…}` interpolated, so `docker compose up` refuses to start with unset secrets. Config validation in CI uses dummy secrets to prove the overlay renders.
4. **Adapter swaps are env-only**, exactly as the ports intend: `PAYMENT_PROVIDER`/`PAYMENT_WEBHOOK_SECRET`, `S3_ENDPOINT`/`S3_BUCKET`/`S3_ACCESS_KEY`/`S3_SECRET_KEY`/`S3_FORCE_PATH_STYLE`, `MAIL_HOST`/`MAIL_PORT`/`MAIL_FROM`, `OTEL_EXPORTER_OTLP_ENDPOINT`. Production config validation (`packages/config`) already rejects dev-default secrets when `NODE_ENV=production`.
5. **Complete CI.** The existing `checks` (lint, typecheck, build, tests as the non-owner DB role) and `e2e` jobs gain a `containers` job: validates the Grafana dashboard JSON, `promtool check config`, the collector config, both compose files (`config -q`, prod overlay with dummy secrets), builds all three hardened images and asserts each runs as `node`. Native Dependabot (`.github/dependabot.yml`: npm, docker, github-actions; minors/patches grouped weekly) automates updates; nothing auto-merges — CI must pass on the PR (`AGENTS.md` §14).

## Alternatives considered

- **Keeping the host-run API/web in "production".** Rejected: unreproducible, and M14's deployment is container-based.
- **`pnpm deploy` per app for the runner.** Rejected for now: with pnpm workspace links the copied-tree layout above is simpler to reason about and was verified by actually starting the API image and resolving `@markethub/config`. Revisit if image size matters.
- **Injecting secrets via Docker secrets/build args.** Rejected for this milestone: env interpolation with fail-closed `:?` guards covers the optional deployment; build args would bake secrets into image history.

## Consequences and trade-offs

- Images are larger than a distilled `pnpm deploy` artefact (workspace tree + pruned modules) but correct and inspectable; size is recorded, not hidden.
- `cap_drop: [ALL]` + non-root + `no-new-privileges` are set in the prod overlay; the dev compose keeps host ergonomics (API/web on host via `host.docker.internal`).
- The prod overlay was validated by `docker compose config` and image builds in CI/locally; a full prod-stack boot against a real database is the deployer's smoke test (see `docs/runbooks.md` §5) — migrations still run as the owner role exactly as in dev.
- Digest pinning of `node:24-alpine` is not yet adopted; the tag was verified with `docker pull` (2026-12-19) per `AGENTS.md` §5 policy, and Dependabot's docker ecosystem watches the Dockerfiles.

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-DEPLOY-1 | Pin base images by digest in the Dockerfiles? | Tag moves would change images silently; digests are stricter but need a bump process. |
| OPEN-DEPLOY-2 | Registry, signing and rollout/rollback tooling for real environments? | The overlay is a single-host deployment; multi-host needs decisions beyond M14 scope. |

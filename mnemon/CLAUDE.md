# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Mnemon

Mnemon is the Aether-os service for the **audit log** (see `../CLAUDE.md` and `../docs/audit.md`). The name comes from the *mnēmōn*, the official who kept the record of a Greek city's transactions. It records every event an organization's changes published, from every service (from Pistis, only its service accounts, API keys and sign-ins), as an append-only entry. Owners and admins read the entries through its API, and Atlas shows them on its Audit log page. Nothing writes entries but the events; nothing deletes them but the retention.

It follows `../docs/engineering.md` like the other services: NestJS 12 (ESM, TypeScript 6), controller → service → TypeORM repository with a mapper, Zod DTOs generated from the spec (`../contracts/mnemon.openapi.yaml`), Postgres with migrations, and tests against Postgres and RabbitMQ in containers. It publishes nothing and calls no other service.

## Commands

```bash
pnpm install                   # from the workspace root (../)
pnpm env:sync                  # at the root (../), once `cp .env.example .env` there; then `docker compose up -d` in ../
pnpm start:dev                 # build, run migrations, then watch mode on $PORT (default 3019)
pnpm build
pnpm lint
pnpm format
pnpm generate:api              # libs/core/src/api/generated from ../contracts/mnemon.openapi.yaml

pnpm migration:run             # on dist/: build first
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it and add it to migrations/index.ts

pnpm test                      # unit tests: payload capping, the event type filter
pnpm test:e2e                  # test/*.e2e-spec.ts against Postgres and RabbitMQ; needs Docker
```

## Configuration

Validated at startup (`libs/core/src/config/env.ts`, `mnemonConfigModule()`); locally from `.env`:

- `DATABASE_URL`, `RABBITMQ_URL`, `OUTBOX_RELAY_INTERVAL_MS` (Mnemon publishes nothing), `PORT` (3019).
- `PISTIS_ISSUER` (and `PISTIS_JWKS` in tests).
- `AUDIT_RETENTION_DAYS` (400), `AUDIT_PRUNE_INTERVAL_MS` (6 hours; 0 turns the pruner off).
- `RATE_LIMIT_DEFAULT` (600 a minute per caller), `RATE_LIMITS`, `TRUST_PROXY`.

## Architecture

`src/` is the app shell; the code lives in `libs/`, aliased `@mnemon/<name>`. The dependency graph is `core` ← `audit`.

- **`core`:** configuration, the database, Krepis re-exported, and Mnemon's API types and Zod schemas.
- **`audit`:**
  - `AUDITED_SERVICES` (`audit-services.ts`): the producers whose events are recorded. `src/app.module.ts` subscribes to each with `auditedRoutingKeys(service)` (queues `mnemon.<service>-events`): `'#'`, but for Pistis only `service-account.*`, `api-key.*` and `sign-in.*`, never its user events (names and email addresses; tested in `audit-services.spec.ts`). A new service that publishes events is added here and to the spec's `AuditService` enum.
  - `AuditRecorder`: handles Krepis's `EVENT_RECEIVED` (every consumed event, in the inbox's transaction, so a failure retries the message) and records events from the audited services.
  - `AuditService.record`: skips an event without `organizationId`, and caps the payload (`capPayload`, `payload.ts`: kept whole up to 16 KiB, else only top-level strings up to 256 characters, numbers, booleans and nulls, marked `payloadTruncated`). It inserts with `ON CONFLICT DO NOTHING` on the event's ID.
  - `AuditService.list`: newest first by `occurredAt`, then ID. It is keyset-paginated with Krepis's cursors, each bound to its filters. The filters are project, service, event type (exact, or a prefix ending in `.`, matched with an escaped `LIKE`), actor (the `sub` or the one it acted for), aggregate, and `from` / `to`. `get` looks an entry up within the organization.
  - `AuditController` (`/v1/organizations/{organizationId}/audit-entries`): `@RequirePermission('org:audit:read')`, owners and admins.
  - `AuditPruner`: every `AUDIT_PRUNE_INTERVAL_MS`, deletes entries older than the retention, 1,000 at a time (`FOR UPDATE SKIP LOCKED`, so instances share it).
  - `audit-entry.entity.ts`: `audit_entries`, with indexes for the organization's list, its resources and the pruner.
- **Access changes:** Polis's `membership.*` events arrive with the rest (`'#'`), and `AccessChangesModule` refuses tokens issued before a member's access changed (`403 ACCESS_CHANGED`).
- **Health:** `/health` checks the database, RabbitMQ (not required) and Pistis.

## Tests

`test/global-setup.ts` starts Postgres and RabbitMQ, applies the migrations and fails if the entities differ from them. `test/audit.e2e-spec.ts` covers:

- an event published to a service's exchange, recorded; Pistis's sign-in recorded and its user event not (never bound);
- events given to the inbox: recorded once, none without an organization, large payloads capped;
- every filter, paging and a cursor's filters;
- permissions: owners and admins only, another organization's entries not found;
- pruning.

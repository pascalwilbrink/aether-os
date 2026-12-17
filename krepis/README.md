<p align="center">
  <img src="assets/logo.webp" width="240" alt="Krepis: a temple's stepped platform with columns rising from it, lit by circuit lines" />
</p>

<h1 align="center">Krepis</h1>

<p align="center"><em>The stepped platform a Greek temple stands on: the shared foundation of the services in Aether-os.</em></p>

`@aether-os/krepis` is the library every NestJS service in [Aether-os](../CLAUDE.md) builds on. It holds what every service needs and nothing that belongs to one service. Shared code goes here; it is never copied from one service to another.

## What it holds

- **Tokens and permissions:** `AuthModule` and its global `AuthGuard` verify Pistis's tokens and turn them into a `Principal`. `permissions.ts` is the one role → permission table, enforced with `@RequirePermission` on routes and `AccessControl` in services. `AccessChangesModule` refuses tokens issued before Polis revoked or changed the principal's access (`403 ACCESS_CHANGED`). `ServiceTokens` gets a service its own token through client credentials.
- **Events:** `EventsModule` and the `DomainEvent` envelope. Events are written to a transactional outbox in the same transaction as the change, then relayed to `<service>.events` on RabbitMQ. Incoming events go through an inbox deduplicated on `eventId`, with retry and dead-letter queues. It also carries commands between services and keeps the trace context in AMQP headers.
- **HTTP conventions:** `configureHttpApp` sets up `/v1`, Zod validation and RFC 9457 problem details. Krepis also provides cursor pagination, transactions, and `DomainError` (→ 409) for business rules.
- **Secrets and outbound calls:** `SecretStore`, with `OpenBaoSecretStore` behind it, stores tenants' secrets. `endpointProblem` and `guardedFetch` check URLs that organizations give a service before it calls them.
- **Running a service:** `startTelemetry` (`@aether-os/krepis/otel`), `createLogger` (JSON lines with the trace and tenant), `HealthModule` (`/health/live` and `/health`), `RateLimitModule`, and `loadOwnSecrets` (`@aether-os/krepis/startup`).
- **Tests and IDs:** test helpers in `@aether-os/krepis/testing`, plus the platform-wide branded IDs (`OrganizationId`, `ProjectId`).

The conventions it puts into code are in [`docs/engineering.md`](../docs/engineering.md), [`docs/identity.md`](../docs/identity.md) and [`docs/events.md`](../docs/events.md). How it's built is in [`CLAUDE.md`](CLAUDE.md).

## How services use it

Services depend on it with `workspace:*` plus `dependenciesMeta.injected`. pnpm copies Krepis into each service, so its peer dependencies (Nest, TypeORM, Zod and the rest) resolve to that service's own copies. `pnpm-workspace.yaml` sets `dedupeInjectedDeps: false` so pnpm never symlinks Krepis instead. Krepis's `build` script refreshes the copies.

## Working on it

```bash
pnpm install          # at the workspace root
pnpm build            # here: the services import the build, so rebuild after a change
pnpm test             # unit tests
pnpm test:e2e         # integration tests against Postgres and RabbitMQ in containers (needs Docker)
```

Krepis has no port, no database of its own and no contracts. A change to it is checked again in every service that depends on it, both in CI and when you run those services' tests.

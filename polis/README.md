<p align="center">
  <img src="assets/logo.webp" width="240" alt="Polis: a walled city with its temples on the hill" />
</p>

<h1 align="center">Polis</h1>

<p align="center"><em>The city-state: the tenancy service of Aether-os.</em></p>

Polis is the tenant root of [Aether-os](../CLAUDE.md). Every other service stores organization and project IDs and resolves them here, and Pistis reads Polis's memberships to put roles in its tokens.

## What it does

- **Organizations,** active or suspended; a suspended organization accepts no writes anywhere.
- **Departments,** grouping an organization's projects (granting nothing).
- **Projects,** each in at most one department, active or archived.
- **Memberships:** which user or service account belongs to which organization, with which roles (`owner`, `admin`, `member`, `viewer`), and **project memberships** (`approver`, `editor`, `viewer`).
- **Persons:** the people of an organization, in any of its departments, each linked to the Pistis user with the same email address; and **teams** of persons.
- **A copy of Pistis's users,** kept from its user events.
- **Events** for every change (`polis.events`), so services react to a suspended organization or a revoked membership before tokens expire, and a backfill of the persons (`POST /v1/persons/announce`).

The roles and permissions are in [`docs/identity.md`](../docs/identity.md). Polis is also the reference implementation of [`docs/engineering.md`](../docs/engineering.md), which new services copy; how it's built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3001
```

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/polis.*.yaml
```

The HTTP API is [`contracts/polis.openapi.yaml`](../contracts/polis.openapi.yaml), its events [`contracts/polis.asyncapi.yaml`](../contracts/polis.asyncapi.yaml).

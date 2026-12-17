<p align="center">
  <img src="assets/logo.webp" width="240" alt="Pistis: two hands meeting in a handshake around a keyhole" />
</p>

<h1 align="center">Pistis</h1>

<p align="center"><em>Trust and good faith: the authentication service of Aether-os.</em></p>

Pistis is the only token issuer of [Aether-os](../CLAUDE.md). It's an OpenID Connect provider that federates external identity providers (Entra ID, Auth0, Google, …), and every other service trusts the tokens it issues, never an upstream provider's.

## What it does

- **Users and their identities:** a person is one user (their `sub` in every token), with any number of linked identities, never matched by email address.
- **Signing in:** with Pistis's own password, or through any configured OpenID Connect provider; failed password sign-ins are rate-limited.
- **Tokens:** organization-scoped JWT access tokens (authorization code with PKCE), carrying the person's roles from Polis's memberships.
- **Service accounts and API keys,** and token exchange for them: task tokens for Hephaestus, automation tokens for Kairos, session tokens for the copilot.
- **Platform services' own tokens** (client credentials).
- **A root account** for a new deployment, which only creates a person's own account on `/setup` and is then disabled.
- **User events** (`user.created`, `.updated`, `.disabled`, `.enabled`) through the outbox to `pistis.events`.

The design is in [`docs/identity.md`](../docs/identity.md); how Pistis is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3003
```

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/pistis.*.yaml
```

The HTTP API is [`contracts/pistis.openapi.yaml`](../contracts/pistis.openapi.yaml), its events [`contracts/pistis.asyncapi.yaml`](../contracts/pistis.asyncapi.yaml).

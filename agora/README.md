<p align="center">
  <img src="assets/logo.webp" width="240" alt="Agora: a marketplace colonnade where small robots gather and trade" />
</p>

<h1 align="center">Agora</h1>

<p align="center"><em>The gathering place: agent management in Aether-os.</em></p>

Agora is where [Aether-os](../CLAUDE.md)'s agents are defined. The agora was the gathering place of the Greek city; here the organization's agents, the skills they use and the councils they form are gathered and versioned, and Hephaestus runs what's published.

## What it does

- **Agents and their versions:** each version is immutable and numbered (instructions, model, tools, skills, capabilities, runtime) and moves draft → published → deprecated, with one published version per agent at a time.
- **Checks on a new version:** its model against Pylon's catalogue, its tools against Hephaestus's tool servers, its skills against Agora's own, and a pinned policy set version against Themis.
- **Skills** ([`docs/skills.md`](../docs/skills.md)): Agent Skills folders in versions, which agent versions pin.
- **Councils** ([`docs/councils.md`](../docs/councils.md)): teams of the organization's agents, a facilitator and members, in published versions like agents'. Their sessions run in Hephaestus.
- **Events** for every change (`agora.events`), from which Hephaestus keeps its copy of agents, versions, skills and councils, and Ergon the agents and councils work is assigned to; a backfill of the agents and councils (`POST /v1/agents/announce`, `POST /v1/councils/announce`).
- **An import** of the agents and skills made in Hephaestus before Agora (`pnpm import:hephaestus`).

How Agora is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3008
```

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/agora.*.yaml and the clients it uses
```

The HTTP API is [`contracts/agora.openapi.yaml`](../contracts/agora.openapi.yaml), its events [`contracts/agora.asyncapi.yaml`](../contracts/agora.asyncapi.yaml).

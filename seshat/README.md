<p align="center">
  <img src="assets/logo.webp" width="240" alt="Seshat: a stylus writing on a glowing scroll beneath a star" />
</p>

<h1 align="center">Seshat</h1>

<p align="center"><em>Writing and record-keeping: project knowledge in Aether-os.</em></p>

Seshat keeps what [Aether-os](../CLAUDE.md)'s agents and people know about the environment they work in: each project's documents, decisions, facts, conventions, architecture notes and lessons learned. People write them, agents propose them, approvers accept them, and everyone searches them, by keywords and by meaning together.

## What it does

- **Knowledge items** per project, and per department (seen read-only by the department's projects), versioned, superseded and retired, never overwritten.
- **A lifecycle:** what people write is accepted at once; what agents propose waits for an approver to accept or reject it.
- **Documents** uploaded to Loculus (PDF and Word included), split into passages and indexed.
- **Repository documents:** the documents of repositories linked to the project, read through Proxenos and indexed again after every push.
- **Episteme's published knowledge,** read-only, where its resource belongs (the organization's seen by every project).
- **Hybrid search:** keywords and meaning, the passages embedded through Pylon and kept in pgvector.
- **Events** for every change (`seshat.events`).

Agents use it through Hephaestus's knowledge tools (search, read, propose) with their task token; people on Iris's Knowledge page. Skills, how an agent does the work, are kept apart, in Agora. The design is in [`docs/knowledge.md`](../docs/knowledge.md); how Seshat is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres with pgvector, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3009
```

Search by meaning needs Pylon and an embedding model's key; without them, search falls back to words only.

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres with pgvector and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/seshat.*.yaml and the clients it uses
```

The HTTP API is [`contracts/seshat.openapi.yaml`](../contracts/seshat.openapi.yaml), its events [`contracts/seshat.asyncapi.yaml`](../contracts/seshat.asyncapi.yaml).

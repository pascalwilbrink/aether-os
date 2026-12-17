<p align="center">
  <img src="assets/logo.webp" width="240" alt="Pylon: a temple gateway with light flowing through it" />
</p>

<h1 align="center">Pylon</h1>

<p align="center"><em>The temple gateway: every model call in Aether-os passes through it.</em></p>

Pylon is [Aether-os](../CLAUDE.md)'s model gateway. A *pylōn* was the monumental gateway of a Greek or Egyptian temple: every model call and embedding goes through this one, which picks the key, checks the budgets and policy, and meters what it cost. Callers keep their providers' own SDKs; nothing else holds a provider key.

## What it does

- **Pass-through provider APIs:** Anthropic, OpenAI, Mistral, Google and Ollama, each provider's own API at `/v1/providers/<provider>/…`, so agents and services use the official SDKs unchanged.
- **The model catalogue:** models and their versioned prices.
- **Provider keys:** an agent's, an organization's or the platform's, kept in OpenBao and never shown again; an organization's Ollama server.
- **Policy:** the model checked against the organization's policies in OPA (Themis's bundle) before every call.
- **Budgets:** an organization's, a project's and an agent's per month, and a task tree's over its life; a task whose budget runs out pauses until there's room again.
- **Metering:** every call recorded and priced, and usage by organization, project, agent, task tree or execution.
- **Embeddings** for Seshat's knowledge.
- **Events** on `pylon.events`: a budget changed, nearly used (80%) or used up; Kerykes turns them into notifications.

The design is in [`docs/pylon.md`](../docs/pylon.md) and [`docs/models.md`](../docs/models.md); how Pylon is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, OpenBao, OPA and the rest
pnpm start:dev        # here: build, migrate, watch on port 3011
```

Then set the organization's provider key on Iris's **Model keys** page.

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/pylon.*.yaml and the clients it uses
```

The HTTP API is [`contracts/pylon.openapi.yaml`](../contracts/pylon.openapi.yaml), its events [`contracts/pylon.asyncapi.yaml`](../contracts/pylon.asyncapi.yaml).

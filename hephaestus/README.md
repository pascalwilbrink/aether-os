<p align="center">
  <img src="assets/logo.webp" width="240" alt="Hephaestus: a hammer striking an anvil in a burst of sparks and lightning" />
</p>

<h1 align="center">Hephaestus</h1>

<p align="center"><em>The smith who does the work: tasks and the agents that run them in Aether-os.</em></p>

Hephaestus runs [Aether-os](../CLAUDE.md)'s agents. A task is one agent doing a piece of work, with the exact agent version it was given, in a hardened sandbox, checked against its acceptance criteria before it can succeed. People also talk to agents and councils here, in sessions.

## What it does

- **Tasks and subtasks** ([`docs/tasks.md`](../docs/tasks.md)): a brief (description, requirements, expected outcome, constraints, deliverables), acceptance criteria, a lifecycle with retries, timeouts, cancellation and concurrency limits, and task plans that split work into subtasks.
- **The runner:** agents run with [Mastra](https://mastra.ai), every model call through Pylon (budgets and metering), every execution a trace in Jaeger and Langfuse and a live activity log.
- **Sandboxes:** a hardened Docker container per execution, with no network or only an allowlist, never a token inside.
- **Repositories:** tasks work in a repository linked to their project and deliver a pull request ([`docs/git.md`](../docs/git.md)).
- **Artifacts and reviews:** text, JSON, files (in Loculus) and pull requests; drafts approved, rejected or sent back by people.
- **Verification:** commands, artifacts, deliverables, manual checks and judges (Kriterion), failures going back to the agent.
- **Task templates,** organization-wide or per project.
- **Tools and skills:** the organization's MCP tool servers and Agora's skills, and knowledge tools on Seshat.
- **Policy:** every input, tool call and output checked with APS against OPA, failing closed ([`docs/policies.md`](../docs/policies.md)).
- **Sessions** ([`docs/interaction.md`](../docs/interaction.md)): a person talking to an agent or a council over AG-UI, the copilot in Iris among them, with council deliberations, plans and decisions ([`docs/councils.md`](../docs/councils.md)).
- **Events** for every change (`hephaestus.events`), and the `task.create` and `task.cancel` commands.

How Hephaestus is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, OPA and the rest
pnpm start:dev        # here: build, migrate, watch on port 3002
```

To run agents, set `AGENT_RUNTIME=mastra` with Pylon running and a model key set in Iris; `AGENT_RUNTIME=echo` finishes every task at once without a model. For agents that work in a shell, `SANDBOX_DRIVER=docker`.

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/hephaestus.*.yaml and the clients it uses
```

The HTTP API is [`contracts/hephaestus.openapi.yaml`](../contracts/hephaestus.openapi.yaml), its events [`contracts/hephaestus.asyncapi.yaml`](../contracts/hephaestus.asyncapi.yaml).

<p align="center">
  <img src="assets/logo.webp" width="240" alt="Ergon: a pickaxe between two gears, over a worker's tool belt" />
</p>

<h1 align="center">Ergon</h1>

<p align="center"><em>Work, the deed done: work management in Aether-os.</em></p>

Ergon holds the work that people, teams, agents and councils do together in [Aether-os](../CLAUDE.md). It records who is responsible, what blocks what, and what happened along the way. A work item is the organizational unit of work. A Hephaestus task is one agent doing it, or part of it. Ergon references tasks but never runs them: an automation in Kairos starts an agent on work assigned to it.

## What it does

- **Work items** in a project, or the organization's work outside any project. Each has a type and a brief, parts (children), an owning department and team, and a fixed lifecycle: `backlog` → `todo` → `in_progress` → `in_review` → `done`, or `cancelled`.
- **Assignments** to persons, teams, agents and councils, with one `responsible` at a time.
- **Dependencies:** `blocks` (refused when it would make a cycle) and `relates_to`; a work item is Blocked when something it depends on is unfinished.
- **Comments,** with every edit kept as a revision, and **activity:** the record of every change and who made it.
- **Artifacts** linked to work: Loculus files, pull requests, Seshat's knowledge, Hephaestus's artifacts, and links.
- **Executions:** Hephaestus's tasks and Kairos's workflow runs done for a work item, followed from their events. A task that starts moves the work to `in_progress`, and one that succeeds moves it to `in_review`.
- **Handoffs:** review, delegation, assistance and takeover, accepted or declined.
- **Work queues** (named filters over the work waiting for someone) and **work templates** (work and its parts, with who is responsible, made in one go).
- **Tools for agents** (an MCP tool server at `/v1/mcp`), the `work-item.create` and `work-item.transition` commands (Kairos's workflows create and move work with them), and an event for every change (`ergon.events`).

Iris shows all of it on a project's Work pages and the organization's. The design, its boundaries and its roadmap are in [`CLAUDE.md`](CLAUDE.md), and how agents are started on assigned work is in [`docs/automations.md`](../docs/automations.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3013
```

```bash
pnpm test             # unit tests: the lifecycle, the dependency graph, artifact references
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/ergon.*.yaml and the clients it uses
```

The HTTP API is [`contracts/ergon.openapi.yaml`](../contracts/ergon.openapi.yaml), its events [`contracts/ergon.asyncapi.yaml`](../contracts/ergon.asyncapi.yaml).

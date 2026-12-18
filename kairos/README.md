<p align="center">
  <img src="assets/logo.webp" width="240" alt="Kairos: a winged hourglass struck by lightning" />
</p>

<h1 align="center">Kairos</h1>

<p align="center"><em>The opportune moment: automations and workflows in Aether-os.</em></p>

Kairos decides when an agent gets to work in [Aether-os](../CLAUDE.md). An automation binds a trigger to the task an agent runs: when a matching event arrives or a schedule comes due, Kairos records a run and asks Hephaestus to start the task. Workflows string several steps together, with waits, approvals and branches.

## What it does

- **Triggers:**
  - schedules (cron expressions in a time zone, at most every 5 minutes);
  - GitHub issue events, through Proxenos, filtered by repository, label and the author's role;
  - work assigned to an agent in Ergon (`ergon.work-assigned`: the work item's brief becomes the task);
  - task outcomes in Hephaestus (failed, succeeded or paused);
  - the platform's events, from a curated catalogue (`GET /v1/automation-events`), with a condition over their fields.
- **Runs:** each firing is recorded, sent to Hephaestus as a `task.create` command over RabbitMQ, and follows Hephaestus's answer.
- **Its own service account** per automation (made in Pistis, with roles in Polis) when none is named, and automation tokens to read what it fires on.
- **Concurrency:** a limit on how many of an automation's tasks run at once, and concurrency keys.
- **Workflows** ([`docs/workflows.md`](../docs/workflows.md)): versioned definitions of task, wait, event, approval, branch, end and work steps (creating and moving Ergon's work), started by an automation, by Ergon's work or by hand, run on Kairos's own Postgres.
- **Events** for every change (`kairos.events`).

How automations work is in [`docs/automations.md`](../docs/automations.md); how Kairos is built, configured and tested is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3005
```

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/kairos.*.yaml and the clients it uses
```

The HTTP API is [`contracts/kairos.openapi.yaml`](../contracts/kairos.openapi.yaml), its events [`contracts/kairos.asyncapi.yaml`](../contracts/kairos.asyncapi.yaml).

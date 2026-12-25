<p align="center">
  <img src="assets/logo.webp" width="800" alt="Aether OS" />
</p>

# Aether OS

Aether OS is a platform for building, running and supporting AI agents. It is both an **agent factory** and an **organizational operating system**:

- **Agent factory:** define agents and teams of agents (councils), version them, give them tools, skills and knowledge, run them in hardened sandboxes, and measure how well they do.
- **Organizational OS:** model the organization the agents work in (organizations, projects, people and their roles, knowledge, connected systems), so that people and agents can share work, follow the same rules and see what the other is doing.

Agents do real work as **tasks**: a brief, acceptance criteria that are checked before a task can succeed, and **artifacts** as the outcome (text, files, pull requests) that people can review, approve or send back. People also work with agents directly, in **sessions**: conversations streamed over [AG-UI](https://docs.ag-ui.com). Every model call goes through one gateway that picks the key, enforces budgets and meters the cost. Every service is traced and logged.

Aether OS is a set of independently deployable services, each owning its own domain and database. They talk through HTTP APIs and RabbitMQ events, never through each other's databases. This repository is a single pnpm workspace with every service, the shared library and the API contracts.

<p align="center">
  <a href="pistis/README.md"><img src="pistis/assets/logo.webp" width="96" alt="Pistis" title="Pistis" /></a>
  <a href="polis/README.md"><img src="polis/assets/logo.webp" width="96" alt="Polis" title="Polis" /></a>
  <a href="ui/atlas/README.md"><img src="ui/atlas/assets/logo.webp" width="96" alt="Atlas" title="Atlas" /></a>
  <a href="initium/README.md"><img src="initium/assets/logo.webp" width="96" alt="Initium" title="Initium" /></a>
</p>
<p align="center">
  <a href="agora/README.md"><img src="agora/assets/logo.webp" width="96" alt="Agora" title="Agora" /></a>
  <a href="themis/README.md"><img src="themis/assets/logo.webp" width="96" alt="Themis" title="Themis" /></a>
  <a href="hephaestus/README.md"><img src="hephaestus/assets/logo.webp" width="96" alt="Hephaestus" title="Hephaestus" /></a>
  <a href="pylon/README.md"><img src="pylon/assets/logo.webp" width="96" alt="Pylon" title="Pylon" /></a>
  <a href="kriterion/README.md"><img src="kriterion/assets/logo.webp" width="96" alt="Kriterion" title="Kriterion" /></a>
</p>
<p align="center">
  <a href="kairos/README.md"><img src="kairos/assets/logo.webp" width="96" alt="Kairos" title="Kairos" /></a>
  <a href="ergon/README.md"><img src="ergon/assets/logo.webp" width="96" alt="Ergon" title="Ergon" /></a>
  <a href="seshat/README.md"><img src="seshat/assets/logo.webp" width="96" alt="Seshat" title="Seshat" /></a>
  <a href="episteme/README.md"><img src="episteme/assets/logo.webp" width="96" alt="Episteme" title="Episteme" /></a>
</p>
<p align="center">
  <a href="proxenos/README.md"><img src="proxenos/assets/logo.webp" width="96" alt="Proxenos" title="Proxenos" /></a>
  <a href="kerykes/README.md"><img src="kerykes/assets/logo.webp" width="96" alt="Kerykes" title="Kerykes" /></a>
  <a href="loculus/README.md"><img src="loculus/assets/logo.webp" width="96" alt="Loculus" title="Loculus" /></a>
  <a href="ui/iris/README.md"><img src="ui/iris/assets/logo.webp" width="96" alt="Iris" title="Iris" /></a>
  <a href="echo/README.md"><img src="echo/assets/logo.webp" width="96" alt="Echo" title="Echo" /></a>
</p>
<p align="center">
  <a href="krepis/README.md"><img src="krepis/assets/logo.webp" width="96" alt="Krepis" title="Krepis" /></a>
  <a href="faber/README.md"><img src="faber/assets/logo.webp" width="96" alt="Faber" title="Faber" /></a>
  <a href="keramos/README.md"><img src="keramos/assets/logo.webp" width="96" alt="Keramos" title="Keramos" /></a>
</p>

<p align="center"><sub>Each tile links to that service's README. From the top: identity and tenancy, agents and their runs, work and knowledge, connections and the people's side, and the foundation and tools underneath.</sub></p>

## Services

|  | Service | Port | Responsibility | Status |
|---|---|---|---|---|
| <a href="ui/iris/README.md"><img src="ui/iris/assets/logo.webp" width="48" alt="Iris" /></a> | [**Iris**](ui/iris/README.md) | 3010 | The web interface for operating Aether OS (Next.js): agents, tasks, reviews, knowledge, connections, budgets, automations, the inbox | Active |
| <a href="ui/atlas/README.md"><img src="ui/atlas/assets/logo.webp" width="48" alt="Atlas" /></a> | [**Atlas**](ui/atlas/README.md) | 3012 | The management interface (Next.js), for an organization's owners and admins: its departments, teams and people | Active |
| <a href="polis/README.md"><img src="polis/assets/logo.webp" width="48" alt="Polis" /></a> | [**Polis**](polis/README.md) | 3001 | Tenancy: organizations, projects, and memberships (who belongs where, with what role) | Active |
| <a href="hephaestus/README.md"><img src="hephaestus/assets/logo.webp" width="48" alt="Hephaestus" /></a> | [**Hephaestus**](hephaestus/README.md) | 3002 | Runs agents: tasks and subtasks, executions in sandboxes, artifacts, reviews, verification, task templates, tool servers (MCP), and sessions with agents and councils | Active |
| <a href="pistis/README.md"><img src="pistis/assets/logo.webp" width="48" alt="Pistis" /></a> | [**Pistis**](pistis/README.md) | 3003 | Authentication: an OpenID Connect provider and the only token issuer. Users and their linked identities, password and external sign-in, service accounts and API keys, task and session tokens | Active |
| <a href="proxenos/README.md"><img src="proxenos/assets/logo.webp" width="48" alt="Proxenos" /></a> | [**Proxenos**](proxenos/README.md) | 3004 | Connections to external systems: the GitHub App, repositories linked to projects, repository tokens, verified webhooks turned into events | Active |
| <a href="kairos/README.md"><img src="kairos/assets/logo.webp" width="48" alt="Kairos" /></a> | [**Kairos**](kairos/README.md) | 3005 | Automations: triggers (such as a GitHub issue) bound to an agent, which create tasks | Active |
| <a href="kerykes/README.md"><img src="kerykes/assets/logo.webp" width="48" alt="Kerykes" /></a> | [**Kerykes**](kerykes/README.md) | 3006 | Notifications: an inbox per person and email, for reviews waiting, failed or paused tasks, budgets and memberships | Active |
| <a href="loculus/README.md"><img src="loculus/assets/logo.webp" width="48" alt="Loculus" /></a> | [**Loculus**](loculus/README.md) | 3007 | Files: each project's files in S3-compatible storage, uploaded and downloaded with signed URLs | Active |
| <a href="agora/README.md"><img src="agora/assets/logo.webp" width="48" alt="Agora" /></a> | [**Agora**](agora/README.md) | 3008 | Agent management: agents and their immutable versions, skills, and councils (teams of agents) | Active |
| <a href="seshat/README.md"><img src="seshat/assets/logo.webp" width="48" alt="Seshat" /></a> | [**Seshat**](seshat/README.md) | 3009 | Project knowledge: documents, decisions, facts, conventions and lessons, with hybrid search (keywords and meaning) | Active |
| <a href="pylon/README.md"><img src="pylon/assets/logo.webp" width="48" alt="Pylon" /></a> | [**Pylon**](pylon/README.md) | 3011 | The model gateway: every model call and embedding goes through it, with the model catalogue, provider keys, metering and budgets | Active |
| <a href="ergon/README.md"><img src="ergon/assets/logo.webp" width="48" alt="Ergon" /></a> | [**Ergon**](ergon/README.md) | 3013 | Work management: work items that people and agents do together, who is assigned, what blocks what, and what happened | Active (first slice) |
| <a href="episteme/README.md"><img src="episteme/assets/logo.webp" width="48" alt="Episteme" /></a> | [**Episteme**](episteme/README.md) | 3014 | Knowledge governance: the organization's policies, procedures and other authoritative knowledge, their versions, review, publication and stewardship | Active (the core) |
| <a href="initium/README.md"><img src="initium/assets/logo.webp" width="48" alt="Initium" /></a> | [**Initium**](initium/README.md) | 3015 | Onboarding: a signed-in person creates an organization from scratch and sets it up (departments and teams, a first project, a model key, colleagues), with their own token | Active (API only) |
| <a href="faber/README.md"><img src="faber/assets/logo.webp" width="48" alt="Faber" /></a> | [**Faber**](faber/README.md) | – | Deployments: a command-line tool that generates a Pulumi TypeScript program for each service and the shared platform, on plain Docker or Kubernetes | Built, nothing deployed yet |
| <a href="keramos/README.md"><img src="keramos/assets/logo.webp" width="48" alt="Keramos" /></a> | [**Keramos**](keramos/README.md) | – | The command-line interface for the platform's users: signing in, organizations and projects, local workspaces, agents and knowledge | Designed |
| <a href="krepis/README.md"><img src="krepis/assets/logo.webp" width="48" alt="Krepis" /></a> | [**Krepis**](krepis/README.md) | – | `@aether-os/krepis`, the shared foundation library for the NestJS services: tokens and permissions, events and the outbox, transactions, pagination, HTTP conventions, telemetry and logging | Active (library) |
| <a href="themis/README.md"><img src="themis/assets/logo.webp" width="48" alt="Themis" /></a> | [**Themis**](themis/README.md) | 3016 | Policies: versioned Rego policy sets per organization and project, served to OPA, enforced with the Agent Policy Specification | Active (first slice) |
| <a href="echo/README.md"><img src="echo/assets/logo.webp" width="48" alt="Echo" /></a> | [**Echo**](echo/README.md) | 3017 | Voice: talking to agents over WebRTC, in the same session as the chat (Python) | Scaffold |
| <a href="kriterion/README.md"><img src="kriterion/assets/logo.webp" width="48" alt="Kriterion" /></a> | [**Kriterion**](kriterion/README.md) | 3018 | Evaluation of agent quality: versioned LLM-judge evaluators per organization, judging tasks' `judge` acceptance criteria through Pylon | Active (first slice) |
|  | [**Mnemon**](mnemon/README.md) | 3019 | The audit log: every organization's changes, recorded from every service's events, read in Atlas | Active (first form) |
|  | [**Archeion**](archeion/README.md) | 3020 | Templates and starter kits: an organization's catalog of versioned packages, turned into scaffolds and provisioning plans | Catalog, rendering and composition built |

The API of each service is specified in [`contracts/`](contracts/) (OpenAPI and AsyncAPI). Every service serves `/health/live` and `/health`.

## How it fits together

```mermaid
flowchart TB
    people(["People"])
    ext(["GitHub, model providers, email"])

    subgraph apps["Interfaces"]
        Iris["Iris<br/>web app"]
        Atlas["Atlas<br/>management"]
        Echo["Echo<br/>voice"]
    end

    subgraph identity["Identity and tenancy"]
        Pistis["Pistis<br/>sign-in, tokens"]
        Polis["Polis<br/>organizations, projects, people"]
        Initium["Initium<br/>onboarding"]
        Archeion["Archeion<br/>templates, starter kits"]
    end

    subgraph agents["Agents and their runs"]
        Agora["Agora<br/>agents, skills, councils"]
        Themis["Themis<br/>policies"]
        Hephaestus["Hephaestus<br/>tasks, sessions, sandboxes"]
        Pylon["Pylon<br/>model gateway, budgets"]
        Kriterion["Kriterion<br/>evaluation"]
    end

    subgraph work["Work and knowledge"]
        Ergon["Ergon<br/>work items"]
        Kairos["Kairos<br/>automations, workflows"]
        Seshat["Seshat<br/>project knowledge"]
        Episteme["Episteme<br/>governed knowledge"]
    end

    subgraph edges["Connections"]
        Proxenos["Proxenos<br/>GitHub, webhooks"]
        Kerykes["Kerykes<br/>notifications"]
        Loculus["Loculus<br/>files"]
    end

    subgraph infra["Shared infrastructure"]
        Bus[("RabbitMQ<br/>events and commands")]
        Bao[("OpenBao<br/>secrets")]
        OPA[("OPA<br/>policy decisions")]
    end

    people --> apps
    apps -->|"HTTP, with the person's token"| identity
    apps --> agents
    apps --> work
    Initium --> Polis
    Archeion -->|packages| Loculus
    Pistis <-->|memberships as claims| Polis
    Agora -->|published versions| Hephaestus
    Kairos -->|task.create| Hephaestus
    Ergon -.->|work assigned| Kairos
    Hephaestus -->|every model call| Pylon
    Hephaestus -->|judge criteria| Kriterion
    Hephaestus -->|knowledge tools| Seshat
    Hephaestus -->|repository tokens| Proxenos
    Hephaestus -->|files| Loculus
    Hephaestus -->|input, tool calls, output| OPA
    Pylon -->|which models| OPA
    Themis -->|bundle| OPA
    Episteme -->|published versions| Seshat
    Pylon --> Bao
    Proxenos <--> ext
    Pylon --> ext
    Kerykes --> ext
    agents & work & identity & edges <-.->|events| Bus
    Bus -.-> Kerykes
```

Every interface calls the services with the signed-in person's token, and Pistis is the only issuer of tokens. Polis says who belongs to which organization and project, and every service checks that against the token. Agents are defined in Agora and run by Hephaestus, as tasks (with a sandbox, verification and reviews) or in sessions (a conversation). Every model call goes through Pylon, which picks the key, checks the budget and asks OPA whether the model is allowed. OPA decides with Themis's policies, and Hephaestus asks it about every model input, tool call and output. Work items live in Ergon, and Kairos turns triggers (a GitHub issue, a schedule, work assigned to an agent, an event) into tasks. Services announce what changed over RabbitMQ, through an outbox, and Kerykes turns the events that need people into notifications. Secrets stay in OpenBao and files in Loculus. The dotted lines are events; the solid ones are calls.

What people do with it, step by step and service by service, is in [`docs/journeys.md`](docs/journeys.md).

## Infrastructure

`docker compose up -d` starts the shared infrastructure for local development. All credentials are fixed, local-only values.

| What | Port | Used for |
|---|---|---|
| Postgres | 5432 | One database per service (`aether` / `aether`) |
| RabbitMQ | 5672 (UI 15672) | Events and commands between services (`aether` / `aether`) |
| OpenBao | 8200 | Secrets: provider keys, credentials (token `dev-root-token`) |
| OPA | 8181 | Policy evaluation |
| OpenTelemetry Collector | 4317 (gRPC), 4318 (HTTP) | Traces and logs from every service |
| Jaeger | 16686 | Traces |
| Langfuse | 3100 | Traces of agent runs: prompts, model and tool calls, cost |
| Grafana | 3300 | Logs (Loki), linked to traces |
| RustFS | 9100 (console 9101) | S3-compatible storage for Loculus and Langfuse |
| Mailpit | 1025 (UI 8025) | Catches all local email |
| Uptime Kuma | 3400 | Health of every service and the infrastructure |
| Dashy | 3500 | Start page linking all of the above |

## Getting started

```bash
pnpm install        # the whole workspace, from this directory
pnpm start:dev      # the infrastructure, then every service and Iris in watch mode
```

Then open Iris at `http://localhost:3010`, or Dashy at `http://localhost:3500` for everything else.

```bash
pnpm build | lint | test | test:e2e    # across every package (test:e2e needs Docker)
pnpm --filter polis test               # one package
```

## Learn more

- [`CLAUDE.md`](CLAUDE.md): how the pieces fit, the conventions every service follows, and local development in detail. Each service has a `README.md` (linked from the table above) and a `CLAUDE.md` of its own.
- [`docs/journeys.md`](docs/journeys.md): user journeys, from starting an organization to an agent's pull request, as diagrams.
- [`docs/`](docs/): the design documents: identity, tasks, events, Git, models, knowledge, skills, councils, interaction, notifications, files, the API and engineering conventions.

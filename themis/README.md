<p align="center">
  <img src="assets/logo.webp" width="240" alt="Themis: balanced scales crossed by a glowing sword" />
</p>

<h1 align="center">Themis</h1>

<p align="center"><em>Law and order: the policy service of Aether-os.</em></p>

Themis holds the policies of [Aether-os](../CLAUDE.md): versioned Rego policy sets per organization and project, built into one bundle that the platform's shared [OPA](https://www.openpolicyagent.org) pulls. Every agent run is checked against them with the [Agent Policy Specification](https://agentpolicyspecification.github.io) (APS), and the strictest decision wins.

## What it does

- **Policy sets,** scoped to an organization (every run in it), a project (every run there) or agents (only the agent versions that pin one).
- **Versions** of each set (Rego modules and params), draft → published → deprecated, with one published version at a time.
- **Checks before publishing:** OPA's strict check, the set's own Rego tests and every decision point evaluated once, so a broken set can't fail every run closed.
- **One bundle for the platform** (`GET /v1/bundles/aether`): the base policies, every published and deprecated version in its own namespace, and which apply to whom. OPA keeps answering from the last bundle it pulled when Themis is down.
- **Pins:** Agora asks Themis whether an agent version may pin a set's version.
- **Decision points:** APS's input, tool calls and output (Hephaestus), which models a run may call (Pylon), and which artifacts need a person's approval (Hephaestus).
- **Events** for every change (`themis.events`).

How policies are written and enforced is in [`docs/policies.md`](../docs/policies.md); Themis's decisions, layout and limits are in [`CLAUDE.md`](CLAUDE.md).

## Running it

Themis runs the `opa` binary (1.4.2, the version docker compose's OPA runs) to check sets and build bundles: put it on the `PATH` or set `OPA_PATH`.

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, OPA and the rest
pnpm start:dev        # here: build, migrate, watch on port 3016
```

```bash
pnpm test                # unit tests (they run opa)
pnpm test:e2e            # against Postgres and RabbitMQ in containers (needs Docker and opa)
opa test policies/base   # the base policies alone
pnpm generate:api        # types and Zod from ../contracts/themis.*.yaml
```

The HTTP API is [`contracts/themis.openapi.yaml`](../contracts/themis.openapi.yaml), its events [`contracts/themis.asyncapi.yaml`](../contracts/themis.asyncapi.yaml).

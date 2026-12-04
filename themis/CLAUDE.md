# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Themis

Themis is Aether-os's **policy** service: versioned Rego **policy sets** per organization and project, built into **bundles** that the platform's shared OPA pulls, so Hephaestus's APS checks decide with each organization's own policies. *Themis* is the Greek goddess of law and order.

Package: **`@aether-os/themis`**, port **`3016`**, database `themis`.

Status: **scaffold.** The service starts, validates its configuration, connects to its database (migration `Initial`: Krepis's outbox and inbox only) and RabbitMQ, verifies Pistis tokens and serves `/health` and `/health/live`. It has **no API, no tables of its own and no events yet**: `../contracts/themis.openapi.yaml` has no operations.

Read the root `../CLAUDE.md` first, then `../docs/policies.md` (what Hephaestus enforces today, the OPA contract and metadata, Next steps 1) and `../faber/CLAUDE.md` (one shared OPA).

## What's decided elsewhere

- **Policy sets are versioned and scoped** to an organization or a project; an agent version references a policy set version (`agent-version.published` carries `policySetVersionId`, null until Themis; `../docs/events.md`).
- **OPA pulls bundles** from Themis; **one shared OPA** serves the platform (`../faber/CLAUDE.md`). Until Themis serves bundles, OPA loads `../infra/opa/policies`.
- **Evaluation fails closed** in Hephaestus (`../docs/policies.md`): Themis being down must never let a run through, and should never stop OPA answering from the bundles it already has.
- **Events:** `policy-set-version.published` (`policySetId`, `policySetVersionId`, `scope`) on `themis.events`; Agora and OPA's bundle refresh consume it (`../docs/events.md`).

## To design before building

Write the answers here (Decisions) before any code:

1. **The model:** policy sets, their versions (draft → published → deprecated, as agents'), their Rego modules and data, who writes them (permissions in Krepis's table).
2. **Bundles:** one per organization, per project, or per policy set version; how OPA authenticates to Themis; how a bundle combines the platform's base policies (`../infra/opa/policies`) with an organization's, which may only tighten them.
3. **Checking Rego** when a version is published (compile, and tests shipped with the set), so a broken policy can't fail every run closed.
4. **How a run finds its policies:** the task's pinned agent version's `policySetVersionId` in the input's metadata (`../docs/policies.md`, the OPA contract).
5. **Iris:** where people write and publish policy sets.

## Layout

The same as every service (`../docs/engineering.md`): `libs/core` (configuration in `config/env.ts`, the database module, the generated API types in `api/generated`), `src/` (the app module, `main.ts` starting telemetry first, migrations), `test/` (e2e against Postgres and RabbitMQ: `health.e2e-spec.ts`). Add a lib per resource (`libs/policy-sets`) when the design is settled.

```bash
cp .env.example .env && pnpm start:dev   # build, migrate, watch (port 3016)
pnpm generate:api                        # types and Zod from ../contracts/themis.openapi.yaml
pnpm build | lint | test
pnpm test:e2e                            # against Postgres and RabbitMQ (Testcontainers; needs Docker)
```

## What Themis must not own

Enforcing decisions (Hephaestus, through APS); evaluating policies (OPA); agents and their versions (Agora); organizations and projects (Polis).

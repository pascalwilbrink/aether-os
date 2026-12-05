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

## Decisions

| Question | Decision |
|---|---|
| **Policy sets** | A set belongs to an organization and has a **scope**: `organization` (applies to every run in it), `project` (to every run in that project) or `agent` (applies only to the agent versions that pin it). Name, description, `active` or `archived`. Archiving stops its published version applying and freezes the set; its versions stay in the bundle, so agent versions pinned to one keep running with it. |
| **Versions** | Numbered from 1, `draft` → `published` → `deprecated`, as agents'. Only a draft changes (`PUT`); one published version per set at a time: publishing deprecates the previous one. A version holds **modules** (`{ path, content }`: Rego files, those ending `_test.rego` are its tests and never bundled) and **params** (a JSON object). |
| **How a set is written** | Its modules use packages under `policy` (`package policy.tool_call`, `package policy.lib`), see their params at `data.policy.params`, and answer an interception point with `data.policy.<input\|tool_call\|output>.decision`, an APS decision. A point a set doesn't define has no opinion (allow). Every set is checked as if it were the only one; Themis moves it into its own namespace when it builds the bundle. |
| **Which apply** | *Live scopes plus pins*: every run is checked by the **platform's base policies**, the **organization's** published sets, its **project's** published sets, and the agent-scoped set version its **agent version pins** (`policySetVersionId`, published or deprecated). The **strictest** decision wins: `deny` over `redact` and `transform` over `audit` over `allow`; a set answering anything but an APS decision denies. A set can only tighten what the base allows. |
| **Permissions** | Organization and agent sets: `org:policy:write` to write, check, publish, deprecate and archive (owners and admins), `org:read` to read. Project sets: `policy:write` in that project (its admins, which only the organization's owners and admins are), `project:read` to read. |
| **Tenancy** | Writes are refused in a suspended organization and for an archived project (asked of Polis, as Loculus does). |
| **Checks** | Publishing runs OPA's own checks (`opa check --strict` on the base and the set together, `opa test` with the set's tests, and every point evaluated once against an empty context) and refuses with `422` and OPA's errors, so a broken set can't fail every run closed. A draft can be checked without publishing. Themis runs the `opa` binary (`OPA_PATH`, the same version as the platform's OPA; in its image). |
| **The bundle** | **One bundle for the platform** (`GET /v1/bundles/aether`), which the shared OPA polls. It holds the base policies (`policies/base`, moved from `infra/opa/policies`), every published and deprecated version (each moved to `data.aether.sets.v_<version ID without dashes>` with `opa refactor move`), and the data that says which apply (`data.aether.scopes`: the organization's and each project's published version keys) and each version's params. Built with `opa build`, cached by its revision (a hash of what's in it), served with that revision as its `ETag` (`304` when OPA has it). |
| **OPA's access** | A `platform:read` client-credentials token from Pistis (client `opa`), through OPA's `oauth2` credentials. Themis down: OPA keeps answering from the bundle it has (and from its `persist`ed copy after a restart), never from nothing. |
| **How a run finds its policies** | From the input's metadata (`organization_id`, `project_id`, `policy_set_version_id`, the agent version's pin), by the base policies' dispatcher: `data.aether.aps.<point>.decision` stays the one decision Hephaestus asks for. |
| **Events** | On `themis.events`: `policy-set.created`, `.updated`, `.archived`; `policy-set-version.created`, `.published`, `.deprecated` (`docs/events.md`). Agora checks pins against them later. |
| **Iris** | A Policies page per organization and per project (sets, their versions, a Rego editor with the check's errors, publish). Not in the first slice. |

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

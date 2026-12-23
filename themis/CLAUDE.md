# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Themis

Themis is Aether-os's **policy** service: versioned Rego **policy sets** per organization and project, built into **bundles** that the platform's shared OPA pulls, so Hephaestus's APS checks and approvals, and Pylon's check of every model call's model, decide with each organization's own policies. *Themis* is the Greek goddess of law and order.

Package: **`@aether-os/themis`**, port **`3016`**, database `themis`.

Status: **the first slice and pins.** Policy sets and their versions (API, checks with OPA, events), the platform's bundle, which docker compose's OPA pulls, and agent versions pinning an agent set's version (checked here when Agora creates the version, passed by Hephaestus on every run). `redact` and `transform` (merged across sets by the dispatcher, applied by Hephaestus to the input and tool calls; `../docs/policies.md`), and `halt` on a tool call's denial. The `model` point: Pylon asks `data.aether.model.decision` before every model call (`../docs/policies.md`, Models). The `approval` point: Hephaestus asks `data.aether.approval.decision` for each artifact of a completed execution (`../docs/policies.md`, Approvals). Not yet: Iris's pages.

Read the root `../CLAUDE.md` first, then `../docs/policies.md` (what Hephaestus enforces today, the OPA contract and metadata, Next steps 1) and `../faber/CLAUDE.md` (one shared OPA).

## What's decided elsewhere

- **Policy sets are versioned and scoped** to an organization or a project; an agent version may pin an agent set's version (Agora's `policySetVersionId`, also on `agent-version.published`; `../docs/events.md`).
- **OPA pulls bundles** from Themis; **one shared OPA** serves the platform (`../faber/CLAUDE.md`).
- **Evaluation fails closed** in Hephaestus (`../docs/policies.md`): Themis being down must never let a run through, and should never stop OPA answering from the bundles it already has.
- **APS is our own draft** (its core in Hephaestus's `libs/policies/src/aps`), so it changes with Aether-os's needs.

## Decisions

| Question | Decision |
|---|---|
| **Policy sets** | A set belongs to an organization and has a **scope**: `organization` (applies to every run in it), `project` (to every run in that project) or `agent` (applies only to the agent versions that pin it). Name, description, `active` or `archived`. Archiving stops its published version applying and freezes the set; its versions stay in the bundle, so agent versions pinned to one keep running with it. |
| **Versions** | Numbered from 1, `draft` → `published` → `deprecated`, as agents'. Only a draft changes (`PUT`); one published version per set at a time: publishing deprecates the previous one. A version holds **modules** (`{ path, content }`: Rego files, those ending `_test.rego` are its tests and never bundled) and **params** (a JSON object). |
| **How a set is written** | Its modules use packages under `policy` (`package policy.tool_call`, `package policy.lib`), see their params at `data.policy.params`, and answer an interception point with `data.policy.<input\|tool_call\|output>.decision`, an APS decision, or Pylon's `data.policy.model.decision` (allow, audit or deny only: which models a run may call, from `input.model` and `input.metadata`), or Hephaestus's `data.policy.approval.decision` (allow, audit or `require_approval` only: which artifacts need a person's approval, from `input.artifact`, `input.task` and `input.metadata`). A point a set doesn't define has no opinion (allow). Every set is checked as if it were the only one; Themis moves it into its own namespace when it builds the bundle. |
| **Which apply** | *Live scopes plus pins*: every run is checked by the **platform's base policies**, the **organization's** published sets, its **project's** published sets, and the agent-scoped set version its **agent version pins** (`policySetVersionId`, published or deprecated). The **strictest** decision wins: `deny` over `redact` and `transform` over `audit` over `allow`; among denials one with `halt` (end the run, rather than return a tool call's denial to the agent; Aether's extension, **Proposal**), and the sets' redactions and transformations are merged into one `redact`, or a `transform` with `redactions` (every operation, then every redaction; `policy_id` names every set that asked). A set answering anything but an APS decision (`apsDecisionProblem` when it's published, `valid` in the dispatcher) denies and halts, as do the pin's problems. A set can only tighten what the base allows. |
| **Permissions** | Organization and agent sets: `org:policy:write` to write, check, publish, deprecate and archive (owners and admins), `org:read` to read. Project sets: `policy:write` in that project (its admins, which only the organization's owners and admins are), `project:read` to read. |
| **Tenancy** | Writes are refused in a suspended organization and for an archived project (asked of Polis, as Loculus does). |
| **Checks** | Publishing runs OPA's own checks (`opa check --strict` on the base and the set together, `opa test` with the set's tests, and every point evaluated once against an empty context) and refuses with `422` and OPA's errors, so a broken set can't fail every run closed. A draft can be checked without publishing. Themis runs the `opa` binary (`OPA_PATH`, the same version as the platform's OPA; in its image). |
| **The bundle** | **One bundle for the platform** (`GET /v1/bundles/aether`), which the shared OPA polls. It holds the base policies (`policies/base`, moved from `infra/opa/policies`), every published and deprecated version (each moved to `data.aether.sets.v_<version ID without dashes>` with `opa refactor move`), and the data that says which apply (`data.aether.scopes`: the organization's and each project's published version keys) and each version's params. Built with `opa build`, cached by its revision (a hash of what's in it), served with that revision as its `ETag` (`304` when OPA has it). |
| **OPA's access** | A `platform:read` client-credentials token from Pistis (client `opa`), through OPA's `oauth2` credentials. Themis down: OPA keeps answering from the bundle it has (and from its `persist`ed copy after a restart), never from nothing. |
| **Pins** | An agent version pins at most one version (`policySetVersionId` in Agora, set when the version is created, never changed). Agora asks Themis before creating it (`POST /v1/organizations/{id}/policy-pin-checks`, `platform:read`): only the `published` version of one of the organization's active `agent` sets is pinnable, anything else `409 POLICY_SET_VERSION_NOT_PINNABLE` (an organization or project set's version applies already). A pinned version deprecated later, or its set archived, keeps applying to the agent versions that pin it (it stays in the bundle); to move on, publish a new agent version. Asked synchronously, like Agora's model and tool checks, rather than from a copy of Themis's events: the check needs Themis's current state and changes nothing. |
| **How a run finds its policies** | From the input's metadata (`organization_id`, `project_id`, `policy_set_version_id`, the agent version's pin), by the base policies' dispatcher: `data.aether.aps.<point>.decision` stays the one decision Hephaestus asks for, `data.aether.model.decision` (`aether/model.rego`, the same dispatcher) Pylon's, and `data.aether.approval.decision` (`aether/approval.rego`) Hephaestus's approvals. At `model`, a set answering `redact` or `transform` denies; at `approval`, anything but allow, audit or `require_approval` requires approval (`valid_at`, `invalid`; `require_approval` ranks with `deny`). |
| **Events** | On `themis.events`: `policy-set.created`, `.updated`, `.archived`; `policy-set-version.created`, `.published`, `.deprecated` (`docs/events.md`). No one consumes them yet: Agora checks pins over HTTP. |
| **Iris** | Built: a Policies page (`/orgs/{id}/policies`: the organization's and agent sets, or a project's with `?project=`; linked from Settings and a project's Settings tab), a set's page (its versions with their modules and params, a Rego editor for a draft or the next version, saving runs the check and shows OPA's problems, Check, Publish (a refusal shows the problems), Deprecate, Archive), and the pin on an agent version's form (the published versions of active `agent` sets). |

## Layout

The same as every service (`../docs/engineering.md`):

- `libs/core`: configuration (`config/env.ts`), the database module, the generated API types (`api/generated`), Polis's generated client (`clients/polis`), Themis's events (`events/`, types from `../contracts/themis.asyncapi.yaml`).
- `libs/tenancy`: Polis, asked before writes (`TenancyService`, `PolisClient` over the generated client with Themis's own token).
- `libs/rego`: `RegoToolchain` (check a version, build the bundle; `INTERCEPTION_POINTS`: APS's three, `model` and `approval`) and `OpaCli`, its implementation with the `opa` binary (each call in a temporary directory of its own; restricted capabilities without `http.send`, `net.lookup_ip_addr` and `opa.runtime`); `module-rules.ts` (Themis's own rules on each module's AST: packages under `policy`, reading only `data.policy`), `sample-contexts.ts` (what each point is evaluated against once).
- `libs/policy-sets`: sets and versions (entities, mappers, `PolicySetsService` with the permission and tenancy checks and the row lock, `PolicySetVersionsService` with the lifecycle, controllers).
- `libs/bundles`: `BundlesService` (the revision from the versions' identities and the scopes, the bundle built once per revision) and `GET /v1/bundles/aether`.
- `policies/base`: the base policies (Rego, package `aether.base.*`), the dispatcher (`aether/aps/decide.rego`, `aether.aps.<point>`, `aether.model` and `aether.approval`), their data (`aether/policy/data.json`: `denied_tools` and `denied_models`, empty) and tests (`aps_test.rego`, `model_test.rego`, `approval_test.rego`). In the image beside `dist/`; found by walking up from `libs/rego` (`findBasePolicies`).
- `src/`: the app module, `main.ts` (telemetry first), migrations (`Initial`, `PolicySets`).
- `test/`: e2e against Postgres and RabbitMQ with a fake Polis (`fake-polis.ts`) and the real `opa`: the API (`policy-sets.e2e-spec.ts`), the bundle evaluated with `opa eval` and pulled by a real `opa run` (`bundles.e2e-spec.ts`).

Configuration (`.env.example`): `DATABASE_URL`, `RABBITMQ_URL`, `PISTIS_ISSUER`, `POLIS_URL`, `PISTIS_CLIENT_ID` (`themis`) and `PISTIS_CLIENT_SECRET` (`themis-dev-secret` locally), `OPA_PATH` (`opa`: the binary, the version docker compose's OPA runs, 1.4.2), `OPA_TIMEOUT_MS` (30 s per `opa` command).

```bash
pnpm start:dev   # after `pnpm env:sync` at the root (../); build, migrate, watch (port 3016)
pnpm generate:api                        # types and Zod from ../contracts/themis.openapi.yaml, events, Polis's client
pnpm build | lint | test                 # unit tests run opa (OPA_PATH or PATH): the base policies' tests, checks, a bundle
pnpm test:e2e                            # against Postgres and RabbitMQ (Testcontainers; needs Docker and opa)
opa test policies/base                   # the base policies alone
GOBIN=/tmp/opa-bin go install github.com/open-policy-agent/opa@v1.4.2   # where no opa binary can be downloaded: built from Go's module proxy (OPA_PATH=/tmp/opa-bin/opa)
```

Locally, docker compose's OPA pulls the bundle from Themis on the host (`../infra/opa/config.yaml`, every 5 to 15 seconds), with a token `opa-token` fetches from Pistis (OPA's own oauth2 credentials need an https token URL; a deployment uses them). It keeps the last bundle in its `opa-data` volume. Before Themis has served one, OPA has no `aether.aps` policies and Hephaestus (`POLICY_DRIVER=opa`) denies every run.

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Themis's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Named limits (`RATE_LIMITS` in `@themis/core`): checking and publishing a version (`policies.check`, 30 a minute per caller, together: each runs `opa`); everything else `RATE_LIMIT_DEFAULT` (1,200 a minute per caller). Tests: `test/rate-limits.e2e-spec.ts`. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## Known limits

- **Slow policies:** OPA has no time limit per query; a set that's slow to evaluate slows every run's decisions (Hephaestus's `OPA_TIMEOUT_MS` then denies them). Checks catch errors, not slowness.
- **Every published and deprecated version stays in the bundle** (pins may need them); pruning versions nothing pins needs to know which agent versions still pin them (Agora) and is still to come.
- **One bundle for the platform:** fine for now; per-organization bundles (OPA's multiple bundles, or discovery) if it grows large.

## What Themis must not own

Enforcing decisions (Hephaestus, through APS); evaluating policies (OPA); agents and their versions (Agora); organizations and projects (Polis).

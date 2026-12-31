# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Keramos

Keramos is Aether-os's **command-line interface**: one `keramos` command for the people who use the platform. Developers use it to build agents and integrations, organization owners and admins to manage their organization, and operators to see how the services are doing. *Keramos* (κέραμος) is Greek for clay, the material that is shaped into useful things.

Package: **`@aether-os/keramos`** (the executable `keramos`), in `keramos/`.

Status: **roadmap steps 1 to 8 built** (2026-12-30): the package, every command of the design declared (those not built fail with exit code 2 and what they wait for), text and JSON output, exit codes, the global configuration with profiles (`config`, `profile`), `keramos.yaml` and the context's resolution; **signing in** (`account login` / `logout` / `whoami` / `status`: the browser and a loopback address, Pistis's `keramos` client, the operating system's credential store, refresh tokens rotated, `KERAMOS_API_KEY` exchanged); **organizations** (`organization list` / `show` / `use` / `create` through Polis's generated client, a slug resolved among the person's memberships, a token per organization); **the local workspace** (`workspace init`: `keramos.yaml`, checked in Polis when signed in); **projects** (`project list` / `show` / `use` / `create` / `archive`, with the organization's token); **clients** generated from the contracts for Polis, Pistis, Agora, Hephaestus, Seshat and Loculus; **the services' health** (`services list` / `status`); **agents** (`agent list` / `show` / `create` / `publish` / `deprecate` / `archive` in Agora, `agent run` through Hephaestus, followed to the end); **knowledge** (`knowledge search` / `ingest`: Seshat, through Loculus's signed upload). This document is the starting point. Its statements are marked like the other components' design documents:

- Statements without a marker are **decided**:
  - Keramos is a client, never a service.
  - Each service owns its business logic.
  - Commands take the form `keramos <resource> <action>`.
  - People sign in through Pistis, with no authentication of Keramos's own.
  - Text output is the default, with JSON on request.
  - Global configuration is kept apart from a local workspace's.
  - Secrets are never kept in plain files.
  - Keramos is TypeScript in the pnpm workspace.
- **(Proposal)** marks a recommendation to confirm, or to build in its smallest form.
- **Open questions** are near the end. Don't settle them silently in code.

Read the root `../CLAUDE.md` first. Then read `../docs/identity.md` (tokens, organizations, roles), `../docs/api.md` (what the services' APIs look like) and `../ui/sign-in/CLAUDE.md` (how Iris and Atlas sign people in, which Keramos mirrors for a terminal).

## What it is, and isn't

- **A client.** Keramos calls the services' public HTTP APIs (`../contracts/*.openapi.yaml`) with the signed-in person's token, the same way Iris does. It has no database, no event consumers and no server.
- **An orchestration layer, only where a person would otherwise make several calls.** An example is `agent run`: it resolves the agent, creates a Hephaestus task, then follows its activity. Every rule (permissions, validation, lifecycles, what "published" means) stays in the service that owns it. When a command would need logic a service doesn't have yet, that logic goes into the service, not into Keramos.
- **Not Faber.** Faber (`../faber/CLAUDE.md`) is the platform's own deployment tooling: it runs in this repository and writes Pulumi programs for the services. Keramos works against a running platform, from anywhere, for its users. `keramos services status` reads health; it never deploys the platform.
- **Not tied to one organization, project or deployment.** The platform URL, the organization and the project all come from configuration or flags (Context, below).

## Command structure

`keramos <resource> <action> [arguments] [options]`, with singular resource names (`agent`, not `agents`). Every command has `--help` and runs without prompts when its arguments and flags are given (Developer experience, below).

Some actions are **local** (they change files on this machine) and some are **remote** (they call the platform). The help text of every command says which. The verbs follow one rule:

- `init` is local: it makes files in a directory.
- `create`, `list`, `show`, `delete` and the services' own actions (`publish`, `archive`, …) are remote.
- `use` only changes Keramos's own context (configuration). It calls a service at most to resolve a name.

The commands below are the target. The Roadmap says which come first, and the service column shows who answers each one.

| Command | Service | Notes |
|---|---|---|
| `account login` / `logout` / `whoami` / `status` | Pistis | Signing in (Authentication, below). `whoami` shows the user, the organization and its role from the token. `status` also shows whether the token is still valid and when it expires (exit code 3 when not signed in). Built. |
| `account create` | Pistis | Open question 2: Pistis has no self-service sign-up yet. |
| `organization create` / `list` / `show` / `use` | Polis | `list` shows the person's memberships. `use` takes a slug or an ID, found among them. `create` makes the person the owner (Polis). Built (Organizations, below). |
| `workspace init` | (local) | Makes a local workspace (Local workspace, below). Built. |
| `project create` / `list` / `show` / `use` / `archive` | Polis | A local workspace's remote side is a Polis project (decided, open question 1). Polis archives projects; Keramos doesn't delete them. Built (Projects, below). |
| `agent create` / `list` / `show` | Agora | Agents and their versions. `create` from flags or from a file in the local workspace. Built (Agents, below). |
| `agent publish` / `deprecate` / `archive` | Agora | In place of the brief's `agent deploy` (decided, open question 3). Built. |
| `agent run` | Hephaestus | Creates a task with the agent in the current project, as a service account, then follows its activity until it ends (`--detach` returns the task). Running a version is Hephaestus's job, always. Built. |
| `knowledge search` | Seshat | The project's hybrid search. Built (Knowledge, below). |
| `knowledge ingest` | Seshat (through Loculus) | Uploads a document to the project's knowledge (Loculus's signed upload, then Seshat indexes it). Built. |
| `knowledge sync` | Seshat / Episteme | Open question 4: what syncing a local `knowledge/` directory means. |
| `services list` / `status` | every service | Each service's `/health` (Krepis's `HealthModule`), with the dependency it reports down. Built (Services, below). |
| `config get` / `set` / `unset` / `list` | (local) | Keramos's own configuration (Configuration, below). Built. |
| `profile list` / `create` / `use` / `delete` | (local) | The platforms Keramos knows (Configuration, below). Built. |

Later resources follow the same pattern when their services are ready: `task`, `workflow` (Kairos), `automation` (Kairos), `work` (Ergon), `policy` (Themis), `file` (Loculus) and `key` and `budget` (Pylon). Adding one must not change Keramos's structure (Code, below).

**Correcting the brief.** The brief that started Keramos described some services differently from what they own. Keramos follows the services as they are in the root `../CLAUDE.md`:

- **Kerykes** is notifications, not integrations. Connections to external systems (GitHub, later Slack and others) belong to **Proxenos**.
- **Kairos** is automations (a trigger bound to an agent) and, since, workflows (`../docs/workflows.md`): versioned definitions of steps, run on Kairos's own Postgres. A `workflow` resource follows Kairos's API when it's added; until a command reads them, there's no `workflows/` directory (open question 5).
- **Episteme** governs the organization's canonical knowledge (policies, procedures, runbooks, their review and publication), not an ontology.

## Context

A command acts **as someone** (the signed-in user), **in an organization** and, for project resources, **in a project**. Keramos resolves each part the same way for every command, the first answer winning:

1. A flag: `--organization <slug|id>`, `--project <slug|id>`.
2. An environment variable: `KERAMOS_ORGANIZATION`, `KERAMOS_PROJECT`.
3. The nearest `keramos.yaml`, looking upwards from the current directory.
4. The global configuration's current profile (set by `organization use`, `project use`, `config set`).

When nothing gives a needed part, the command fails and names the flag to pass. It never guesses. The one exception is `organization use`: with exactly one membership, that membership is the answer (built).

A Pistis token is **scoped to one organization** (`../docs/identity.md`), so the organization chosen decides which token is used (Authentication, below). `--organization` on a single command uses (or gets) that organization's token for that command only.

## Authentication

Built (step 3, `src/auth/`, `src/commands/account.ts`):

- **Signing in** (`account login`) uses OAuth 2.0 for native apps (RFC 8252): the authorization code flow with PKCE (S256), `state` and `nonce`, through `openid-client` (Pistis's discovery at `<Pistis>/oidc`). Keramos listens on `http://127.0.0.1:<a port the system picks>/callback` (`loopback.ts`: only `/callback` with the right `state` ends it, anything else gets a 404), opens the browser (`browser.ts`: `open`, `xdg-open` or the Windows URL handler) and prints the address too, redeems the code and keeps the refresh token. `--no-browser` only prints the address. It gives up after 5 minutes. The **public client `keramos`** is in Pistis's development clients and in every deployment's `PISTIS_CLIENTS` (Faber's `KERAMOS_CLIENT`): `application_type: native`, redirect `http://127.0.0.1/callback`, which oidc-provider accepts on any port of a loopback address (http only), `authorization_code` and `refresh_token`, no secret. Pistis has no device authorization grant, so on a machine without a browser people open the printed address elsewhere on the same machine, or use an API key (below).
- **Scopes and resource:** like Iris (`../ui/sign-in/CLAUDE.md`): `openid profile email api offline_access`, `prompt=consent` (oidc-provider gives a refresh token only then), and the resource `urn:aether-os:org:<id>` for the context's organization, else `urn:aether-os`. An organization given by slug is found among the person's memberships (Organizations, below); signed in to nothing yet, `login` signs in to the platform first to ask Polis, then to the organization (two trips through the browser, the second usually without a page).
- **Where sign-ins live** (`token-store.ts`): the operating system's credential store through `@napi-rs/keyring` (macOS Keychain, Windows Credential Manager, the Secret Service on Linux), **one entry per platform** (service `keramos`, account the issuer) holding JSON: the person's `sub`, name and email address from the ID token, and a **refresh token per resource** (the platform and each organization signed in to). Access tokens are never stored: each run refreshes and keeps them in memory for the run (Windows limits an entry to 2560 bytes, which three access tokens would pass). Signing in as someone else on the same platform replaces the entry. `account login` checks the store can keep something (writing and deleting a probe entry) **before** opening a browser; where it can't (a Linux without the Secret Service, a CI container), it refuses with exit code 1 and points to `KERAMOS_API_KEY` (decided, open question 7): no encrypted or plain token file.
- **Refresh** (`credentials.ts`, `Credentials`): an access token is refreshed with the resource's refresh token a minute before it expires; Pistis rotates refresh tokens, so the new one is stored before the access token is used. A refusal (expired, revoked, the membership gone: Pistis asks Polis at every refresh) forgets that resource's token and ends with exit code 3, "Your sign-in has ended".
- **Changing organization:** a token is for one organization, so the first `organization use` of another signs in to it in the browser; later ones refresh the kept sign-in. If Pistis's browser session is still there, it answers without a sign-in page. Open question 6.
- **Automation and CI:** an **API key of a service account** (Pistis's service accounts, `aos_…`), given in `KERAMOS_API_KEY`, is exchanged for a service account token at every run (Pistis's token exchange, client `api-key`) and **never stored**. It's scoped to the service account's organization (and the key's project and agents), whatever `--organization` says. With it, `whoami` and `status` show the service account, `login` refuses (exit code 2: unset it to sign in as yourself), `logout` has nothing to do, and a key Pistis refuses is exit code 3. Keramos never asks for a password itself and never sends one to Pistis's API.
- `account logout` revokes the current resource's refresh token at Pistis and forgets it; `--all` does every resource on the platform and deletes the entry. A Pistis that can't be reached is said, and the sign-in forgotten anyway. Pistis's browser session stays (it's the browser's): the text says so.
- `whoami` and `status` refresh, since only Pistis knows a sign-in still holds; they read the access token's claims (`sub`, `sub_type`, `org_id`, `org_roles`, `exp`) unverified, for showing only. Services verify tokens.
- **Tests:** `src/testing/fake-pistis.ts` is a small authorization server in the test process (discovery, keys, the authorization endpoint signing a person in at once, codes with PKCE, refresh tokens that rotate, revocation, API keys), checking what Pistis checks of Keramos; a fake browser follows its redirect to the loopback (`account.spec.ts`, `loopback.spec.ts`). Pistis's own e2e test signs the `keramos` client in on loopback addresses of any port and refuses others (`../pistis/test/oidc.e2e-spec.ts`). Tried once against a running Pistis with Chromium filling its sign-in page.

## Organizations

Built (step 4, `src/commands/organization.ts`, `src/organizations.ts`, `src/clients/polis/`):

- **Polis's client** is generated from `../contracts/polis.openapi.yaml` (`openapi-ts.config.ts`: types, `@hey-api/client-fetch` and its SDK into `src/clients/polis/generated/`, committed, `pnpm generate:api`), behind a `Polis` interface whose calls each take the token they're made with, since a token is for one organization. `src/clients/problem.ts` turns the services' problem details into Keramos's errors: 401 and `ACCESS_CHANGED` exit 3, 403 exit 5, 404 exit 4, anything else exit 1, with the detail and the trace ID, and the problem document itself on stderr in JSON mode; a service that can't be reached says its URL.
- **Slugs** are found among the person's memberships (`GET /v1/memberships?subjectType=&subject=`, every cursor followed: each item has the organization's name and slug), never with `GET …/by-slug/{slug}`, which answers only with a token for that organization already. The memberships are asked for with the platform's token if Keramos holds one, else the context organization's, else any it holds; with `KERAMOS_API_KEY`, the service account's (its one organization). Every command resolves the context's organization this way when it's a slug (`Run.organizationId()`, once per run).
- `organization list`: the memberships as a table (slug, name, roles, ID, `*` on the current one), or `{ items, nextCursor: null }` in JSON.
- `organization show [organization]`: the organization (by default the context's) read with its own token (`GET /v1/organizations/{id}` needs `org:read` there) and the person's roles; without a token for it, what the membership says, and a note pointing to `use`.
- `organization use [organization]`: a slug or an ID, or with one membership that one (several: exit 2 naming one). It gets a token for it (refreshing the kept sign-in, or signing in in the browser, `--no-browser` printing the address; an ended sign-in signs in again), then writes its **ID** to the current profile, unsetting the profile's project when the organization changed. When `KERAMOS_ORGANIZATION` or `keramos.yaml` still decides, it says so. With `KERAMOS_API_KEY` it only accepts the key's organization.
- `organization create <name>`: `POST /v1/organizations` with the person's token; the slug comes from the name (lowercase ASCII letters, digits and single hyphens, 63 at most) unless `--slug` gives one; Polis makes the person the owner and refuses a taken slug (exit 1). `--use` then uses it as `organization use` does.
- **Tests:** `src/testing/fake-polis.ts` answers memberships (one per page, to follow cursors), an organization with a token for it and creation, from the fake Pistis's person and API keys, so a sign-in and Polis agree (`organization.spec.ts`). Tried once against a running Pistis and Polis: signing in, `create --use`, `list`, `show`, switching between two organizations, `whoami` with each organization's token.

## Projects

Built (step 6, `src/commands/project.ts`, `src/projects.ts`):

- Every project command acts in the context's organization (exit 2 without one) with **that organization's token** (exit 3 naming `organization use` without a sign-in to it): Polis's project routes are under the organization.
- **A project given by slug** is found in the organization's projects the person can read (`GET /v1/organizations/{id}/projects`, every cursor followed); **one given by ID** is read directly (`GET …/projects/{id}`, `project:read` in it). Polis has no lookup by slug for projects (Rules, IDs at the edges). Neither found is exit 4, naming the organization by its slug.
- `project list`: the projects as a table (slug, name, status, ID, `*` on the current one), the archived ones only with `--archived` (their number said otherwise); `{ items, nextCursor: null }` in JSON.
- `project show [project]`: a project, by default the context's (exit 2 naming `project use` without one).
- `project use <project>`: writes the project's **ID** to the current profile, with its organization's ID when the profile named another (said); an archived project is said, and used. When `KERAMOS_PROJECT` or `keramos.yaml` still decides, it says so. Unlike `organization use`, it never picks a project by itself: the context rule's one exception stays `organization use`'s.
- `project create <name>`: `POST …/projects` with the organization's token; the slug from the name as `organization create`'s (or `--slug`), `--description`; Polis gives the creator a role in it and refuses a taken slug (exit 1). `--use` then uses it.
- `project archive <project>`: always named, never the current one by default; archived as read (`If-Match` with the version listed, so a change in between is Polis's `412`), and "archived already" when it was. Archiving the current project says so. Deleting an archived project stays in Atlas (`../docs/deletion.md`).
- **Tests:** the fake Polis answers projects (listed one per page, one by ID, created, archived with `If-Match`) with the organization's token only (`project.spec.ts`).

## Services

Built (step 7, `src/commands/services.ts`, `src/health.ts`):

- `services list` is local: every service Keramos knows (`src/services.ts`), its URL in the current profile and where that comes from (`override`: the profile's `services.<service>.url`; `domain`: `https://<host>.<domain>`; `local`: the development port). It calls nothing.
- `services status [service...]` asks each service (all by default, in parallel) for `GET /health`: public, unversioned, no token, so not in the contracts; the report's shape is Krepis's `HealthReport`, mirrored in `health.ts` since Keramos never imports Krepis. Each line shows the service's own status (`ok`, `degraded`, `down`), or `unreachable` (no answer within `--timeout`, 5 s by default, or refused) or `unknown` (an answer that isn't a health report, such as a wrong URL's 404), how long it took, and the checks it reports down (required first, optional ones marked, with their error). JSON is `{ items, nextCursor: null }`, each item the service, its URL, status, time and the report or error.
- **Exit code 1** when any service is `down`, `unreachable` or `unknown`; `degraded` (an optional dependency down) still counts as up, as Krepis answers it `200`. A service name Keramos doesn't know is exit 2.
- In a deployment only the services Faber routes publicly can answer (Polis, Pistis, Proxenos, Hephaestus, Kerykes, Agora, Seshat and Loculus so far); the others are `unreachable` from outside until their descriptor has a `route` (open question 8), or give their URL with `config set services.<service>.url`.
- **Clients:** `openapi-ts.config.ts` generates Polis's, Pistis's, Agora's (with its Zod schemas), Hephaestus's, Seshat's and Loculus's from the contracts into `src/clients/<service>/generated/` (committed, `pnpm generate:api`), each behind a small wrapper with the calls the commands make (`src/clients/<service>/index.ts`).
- **Tests:** a stub server answering `/<service>/health` as told (ok, degraded, down with a `503`, a 404, no answer) with every service's URL pointed at it (`services.spec.ts`).

## Agents

Built (step 8, `src/commands/agent.ts`, `src/clients/agora/`, `src/clients/hephaestus/`, `src/clients/pistis/`). Every agent command acts in the context's organization with its token (Projects' rules); `run` in the context's project too.

- **An agent given by name** is found among the organization's agents (`GET …/agents`, every cursor), active ones first; an ID is read directly. Agora doesn't keep names unique: two active agents with the name is exit 2 listing their IDs. A version is given by number or ID (`--agent-version`: Commander keeps `--version` for Keramos's own).
- `agent list`: name, status, whether a version is published, ID; archived agents only with `--archived` (their number said otherwise). `agent show <agent>`: the agent and its versions (newest first); JSON is the agent with `versions`.
- `agent create [name]`: from `--description`, or from a file (`--file`, relative to the working directory, usually the workspace's `agents/`): YAML in the shape of Agora's create request (`name`, `description`) with the first version's create request under `version`, checked against the Zod schemas generated from Agora's contract before anything is sent (exit 2 naming each field). Agora creates the agent, then the version (its own checks: Pylon's model, Themis's pin, Hephaestus's tools), then `--publish` publishes it. A refusal after the agent was made says what was made already (the agent without a version, or the version unpublished), since a retry would make another.
- `agent publish <agent>`: the latest draft by default (exit 1 without one); `agent deprecate <agent>`: the published version by default. Agora's standalone deprecation (`POST …/versions/{versionId}/deprecate`, added for this step) leaves the agent with none published, so Hephaestus starts no new task with it until a version is published again.
- `agent archive <agent>`: by name or ID, `If-Match` the version read; an archived agent is said, not an error.
- `agent run <agent> <title>`: a Hephaestus task in the context's project (exit 2 naming `project use` without one), `--description`, `--agent-version` (else the published one, Hephaestus's choice). **Tasks run as service accounts, never as people** (`../docs/identity.md`), so `--as <service account>` names one by name or ID among the organization's active ones (Pistis's `GET …/service-accounts`, `member:read`); with `KERAMOS_API_KEY` it's the key's own service account. Without one it's exit 2 listing the names. Each run sends a new `Idempotency-Key`.
- **Following:** unless `--detach`, Keramos reads the task every second (`Deps.pollIntervalMs`) and each of its executions' activity (`GET …/executions/{id}/events?after=`), printing every event once, oldest first: `--- execution N (attempt A)`, then `HH:MM:SS [level: ][tool: ]message`, and `--- task <status>`. It stops when the task succeeds (its primary artifact named), waits for a review or is paused (said, exit 0), or fails or is cancelled (exit 1, with the failure reason). In JSON mode the activity goes to stderr and stdout gets the task as Hephaestus last answered it.

## Knowledge

Built (step 8, `src/commands/knowledge.ts`, `src/clients/seshat/`, `src/clients/loculus/`), in the context's project with the organization's token:

- `knowledge search <query...>`: Seshat's hybrid search; `--type` (one or more of `document`, `decision`, `fact`, `convention`, `architecture`, `lesson`), `--proposed` (proposals waiting for a person too), `--limit`. Each result shows the item's title, type, status, version, how it matched and the passage. When Seshat searched by keywords only (`semantic: false`, it couldn't embed the query) the text says so.
- `knowledge ingest <file>`: the file's size and SHA-256, its content type from the extension (`.md`, `.txt`, `.csv`, `.json`, `.html`, `.pdf`, `.docx`; else `application/octet-stream`, or `--content-type`), declared in Loculus (`POST …/files`), uploaded to the signed URL (`PUT`, the bytes never through a service), completed (Loculus checks size and checksum), then given to Seshat as a document (`POST …/knowledge/documents`, `--title`, `--tag`), which indexes it in the background: the item's indexing status is shown (`unsupported` said). A refusal from Seshat names the file already in Loculus.
- `knowledge sync` stays declared (open question 4).
- **Tests:** `src/testing/fake-services.ts` answers Agora, Hephaestus (tasks moving through a planned list of statuses, with activity per execution, two events a page), Seshat and Loculus (its signed upload on the same server) as their contracts say, with the organization's token only; the fake Pistis lists service accounts (`agent.spec.ts`, `knowledge.spec.ts`).

## Configuration

Keramos has two kinds of configuration, which never mix:

- **Global (per user):** `$XDG_CONFIG_HOME/keramos/config.yaml` (`~/.config/keramos/` by default, `%APPDATA%\keramos\` on Windows). Several platforms (local development, staging, production) are kept as **profiles**, chosen with `--profile` or `KERAMOS_PROFILE`, else the one marked current (`profile use`), else `local`. Each profile holds the platform's `domain`, its organization and project, the output format, and per-service URL overrides. `local` always exists, even without the file. The file is written readable by the user only (`0600`). Its schema is strict: an unknown key, including any credential, is an error naming the file.
- **Local (per workspace):** `keramos.yaml` in the workspace's directory. It's committed with the workspace, so it never holds a credential or anything personal.
- **Precedence:** a flag beats an environment variable (`KERAMOS_*`), which beats `keramos.yaml`, which beats the global configuration, which beats the defaults.
- **Service URLs** (decided, open question 8): **a host per service**, as Faber routes them: each service at `https://<host>.<domain>`, the host being the descriptor's `route.host`, which is the service's name except Pistis's `auth` (`src/services.ts`). A profile can override a single service's URL (`services.agora.url`). A profile without a domain is the local development platform: every service on `http://localhost:<port>` (root `../CLAUDE.md`, Local development). Pistis's issuer comes from its discovery document (`/.well-known/openid-configuration`), never from configuration.
- `config get` / `set` / `unset` / `list` read and write the current profile (`--local` writes `keramos.yaml`, keeping its comments). The keys are `domain`, `organization`, `project`, `output` and `services.<service>.url`; `keramos.yaml` holds only `organization` and `project`. A key that names a credential (`token`, `apiKey`, `secret`, …) is refused with a pointer to `account login` and `KERAMOS_API_KEY`. `config list` shows every setting in effect and where it came from.

## Local workspace

`keramos workspace init [directory]` makes a directory for working with Aether-os as code. It's meant for a repository a team commits: agent definitions, knowledge to upload, and the link to the organization and project it belongs to.

```yaml
# keramos.yaml: written by `keramos workspace init`, then edited.
# The organization and project in Polis this workspace belongs to, by slug
# or ID. Committed with the workspace: never a credential (keramos/CLAUDE.md).
organization: acme
project: platform-team
```

Built (step 5, `src/commands/workspace.ts`): `init` writes the file above into the directory given (made if needed; here by default), with the organization and project in effect from `--organization` and `--project`, `KERAMOS_ORGANIZATION` and `KERAMOS_PROJECT`, or the profile, never from a `keramos.yaml` above it (a workspace inside another is said, and comes first there). What isn't given stays a commented line, with the `config set --local` that sets it; a project needs its organization (exit 2).

Rules:

- `init` writes `keramos.yaml` and **only the directories a command reads**. At first that's just `keramos.yaml`. `agent create --file` reads agent files from wherever they're given (`agents/` by convention; `init` doesn't make it), `knowledge/` comes with `knowledge sync`. The brief's `workflows/` and `config/` have no command that would read them, so they aren't made (open question 5).
- `init` refuses a directory that already has a `keramos.yaml`, as `faber init` refuses an existing descriptor.
- `init` checks the organization and project exist when signed in, and writes them unchecked (saying so) when not. Built: the organization among the person's memberships, the project in the organization's projects it can read (`GET /v1/organizations/{id}/projects`, with that organization's token; signed in only to the platform, the project is written unchecked and `organization use` named), each written as its slug; one Polis doesn't know is exit 4 and nothing is written. An archived project is said, and written.
- Agent files are YAML in the shape of Agora's create request (`../contracts/agora.openapi.yaml`), with the first version's under `version`, validated with the Zod schemas generated from it (built). Keramos doesn't invent a format of its own:

```yaml
# agents/triage.yaml: `keramos agent create --file agents/triage.yaml --publish`
name: Triage
description: Sorts new issues
version:
  instructions: Read the issue and label it.
  model: { provider: anthropic, model: <a model in Pylon's catalogue> }
  capabilities: []
  tools: []
  skills: []
  runtime: { provider: mastra, executionMode: standard, sandboxRequired: false }
```

## Output and exit codes

- `--output text` (the default) is for people: tables and short summaries. `--output json` writes exactly what the service returned (one JSON document per command; lists as `{ "items": [...], "nextCursor": ... }`). `KERAMOS_OUTPUT=json` sets the default.
- In JSON mode, prompts, spinners and progress go to stderr or are off. Stdout is the result alone.
- Lists follow the services' cursor pagination (`../docs/api.md`): `--limit`, and `--all` to follow every cursor.
- **Errors** are the services' problem details (RFC 9457), shown as their `title` and `detail` with the request's trace ID (for finding it in Jaeger). In JSON mode they are written to stderr as the problem document.
- **Exit codes (Proposal):**

  | Code | Meaning |
  |---|---|
  | 0 | Success |
  | 1 | The command failed (a service refused it, or a 5xx) |
  | 2 | Wrong usage (unknown flag, missing argument), or a command that isn't implemented yet (as Faber) |
  | 3 | Not signed in, or the token can't be refreshed |
  | 4 | Not found |
  | 5 | Forbidden (the role doesn't allow it) |

## Developer experience

- **Prompts only where they help, and only in a terminal.** When stdin isn't a TTY, or with `--no-input` or `CI=true`, a missing value is an error naming its flag, never a prompt.
- **Help on every command**, with an example. `keramos <resource>` alone lists its actions.
- **Errors say what to do next:** "Not signed in: run `keramos account login`" and "No project: pass `--project` or run `keramos project use`".
- **Nothing surprising.** No telemetry, no update checks and no network call that the command doesn't need.

## Code

Same libraries as Faber, so the repository's two CLIs read alike: **commander** for commands, **@inquirer/prompts** for prompts, **yaml**, **zod**, ESM, TypeScript built with `tsc`, tested with vitest, linted with oxlint, formatted with prettier.

```
keramos/src/
  cli.ts              # the entry point: runs the program with the process's environment
  program.ts          # registers every resource's commands, maps errors to exit codes
  errors.ts           # the errors commands end with, each with its exit code
  output.ts           # text tables and JSON, problem documents on stderr
  services.ts         # the services: their local ports and hosts
  context.ts          # resolving the profile, organization, project, output and service URLs
  testing/            # a sandbox per test (configuration, working directory, captured output), a fake Pistis, a fake Polis, and fake Agora, Hephaestus, Seshat and Loculus
  config/             # the global file and keramos.yaml, with Zod schemas
  commands/           # one file per resource (`config.ts`, `profile.ts`), `declared.ts` for those not built yet, `run.ts` for what every action gets
  auth/               # Pistis (openid-client), the token store, credentials (refresh, API key), the loopback, the browser
  clients/            # one client per service, behind an interface, generated from the contracts (Polis, Pistis, Agora, Hephaestus, Seshat, Loculus); problem details to errors
  health.ts           # a service's /health, as Krepis's HealthReport
  organizations.ts    # the person's memberships, and a slug or ID found among them
  projects.ts         # the organization's token, and a project found by slug or ID
```

Every run gets its environment (`Deps`: output streams, environment variables, working directory, home), never the process's globals (and the token store, the browser and the sign-in's timeout), so tests run the whole program in a temporary directory (`src/testing/sandbox.ts`).

- **Commands don't call HTTP.** A command gets what it needs from a small set of interfaces (`Clients`, `ContextResolver`, `TokenStore`, `Prompts`, `Output`) passed in when the program is built. Tests build the program with fakes, as Faber's tests pass `Prompts`.
- **Clients are generated from the contracts** with `@hey-api/openapi-ts` (`../docs/engineering.md`), from `node_modules/@aether-os/contracts/*.openapi.yaml`, with `pnpm generate:api` and committed like the services'. A thin wrapper per service adds the base URL, the token and problem-details errors. Keramos depends on `@aether-os/contracts` with `workspace:*`. It never imports a service's code, and never Krepis (Krepis is for NestJS services).
- **A new resource** is a new file (or folder) under `commands/`, its client if new, and one line in `program.ts`; its entry leaves `declared.ts`. Nothing else changes.
- **Tests:**
  - **Unit tests** for each command against fake clients: arguments, prompts, output and exit codes.
  - **Context resolution:** every precedence order.
  - **Configuration** files.
  - **The sign-in flow** against a fake authorization server.
  - **Client tests** against a stub HTTP server answering from the contract's examples **(Proposal)**.
  - **Later, an e2e run** against the services started as their e2e tests start them.

## Rules

- **No business logic.** If a command needs a rule, the owning service gets it. Keramos checks only what it needs to ask a sensible question or show a clear error.
- **No secrets in files.** Tokens go in the credential store. API keys come from the environment and are never written to disk. Neither `keramos.yaml` nor the global file holds a credential.
- **Never by email.** People and users are identified as the services identify them (Pistis's `sub`, Polis's IDs and slugs), never by matching email addresses (`../docs/identity.md`).
- **IDs at the edges, names for people.** Commands accept slugs or names where the service can resolve them, and IDs always. Polis resolves an organization's slug itself (`by-slug`); a project's slug is found in the organization's project list until Polis has the same lookup. JSON output always carries IDs.
- **Same API rules as everyone:** only the public `/v1` APIs, with an `Idempotency-Key` on every create a retry could repeat (a new key per command run, reused on its retries).

## Open questions

1. **Decided (2026-12-30): projects.** The remote side of a local workspace is a Polis project; `project create` / `list` / `show` / `use` / `archive`, `workspace` only for the local directory. What was asked: Polis has organizations, departments, projects and teams, and no workspaces. In Hephaestus a *workspace* is a task's sandbox (`workspace:read` and `workspace:manage` in `../docs/identity.md`), so the word is already taken. **(Proposal)** The remote side of a local workspace is a **Polis project**. The commands would be `project create` / `list` / `show` / `use` / `archive` (Polis archives projects; it doesn't delete them), with `workspace` kept only for the local directory (`workspace init`). The alternative is to keep the brief's `workspace create` and friends as names for projects, at the cost of two meanings for one word.
2. **`account create`.** Pistis has no self-service sign-up. `POST /v1/users` is for platform operators (`platform:manage`), and a person otherwise becomes a user at their first sign-in through an external provider. Options:
   - `account create` opens Pistis's sign-in page, so the first sign-in creates the account where a provider is configured.
   - Pistis gets a sign-up flow first (it would need email verification, `../docs/invitations.md`).
   - `account create` is an operator command (`--platform`).

   Until this is settled, `account create` isn't built.
3. **Decided (2026-12-30): `agent publish` / `deprecate` / `archive`, no `deploy`.** What was asked: Agora's lifecycle is draft → published → deprecated → archived, and Hephaestus runs the published version on demand. There's no deployment step. **(Proposal)** `agent publish` (and `deprecate`, `archive`) instead of `deploy`. If "deploy" should mean more later (an agent served on a channel, an automation), it belongs to the service that would own it (Kairos, Proxenos).
4. **`knowledge sync`.** Syncing a local `knowledge/` directory could mean:
   - Markdown files becoming Seshat knowledge items (written by people, so accepted).
   - Files uploaded as documents through Loculus (`knowledge ingest`, many at once).
   - Episteme resources' drafts (governed, reviewed before publishing).

   Each has different rules about who may write and what happens on a change. **(Proposal)** Build `search` and `ingest` first, and decide `sync` with Seshat's and Episteme's owners.
5. **Workflows: Kairos's.** Kairos has built workflows since this was written (`../docs/workflows.md`), so `keramos workflow` follows Kairos's API when it's added. Still open: whether a local `workflows/` directory holds definitions to publish, and what syncing it would mean (as `knowledge sync`, open question 4).
6. **One sign-in for several organizations.** Pistis issues a token per organization, and Iris gets another organization's token with a new sign-in round trip. A CLI can do the same through the browser. Could Pistis issue a token for another of the person's organizations from the refresh token instead (a refresh with another `resource`), so `organization use` needs no browser? That's Pistis's decision.
7. **Decided (2026-12-30): refuse and point to `KERAMOS_API_KEY`.** Machines without a credential store (CI containers, minimal Linux). The options were:
   - Refuse and point to `KERAMOS_API_KEY`.
   - An encrypted file with a passphrase.
   - A plain file readable only by the user (`0600`), behind a flag that says what it does.

   The brief says no plaintext credentials, which rules out the last one by default.
8. **Decided (2026-12-30): a host per service** (Configuration, Service URLs). Still to do in Faber: a `route` in the descriptor of each service Keramos calls (Polis, Agora, Seshat, Loculus, Kairos, … beside Pistis, Proxenos and Hephaestus), with each step that adds the commands calling it. What was asked: Faber's descriptors currently route only Pistis, Proxenos and Hephaestus publicly (`../faber/CLAUDE.md`, open question 5). Keramos needs Polis, Agora, Seshat, Loculus and the rest from outside the cluster too. Iris calls them from its own server, which a CLI can't. Options:
   - One public host with a path per service (`api.<domain>/polis`, the shape Faber's descriptor example already shows). That would make each service's URL `<platform>/<service>`.
   - A host per service.
   - A gateway.

   This is the same decision as Faber's routes, so settle it there and have Keramos follow. Polis's descriptor has its route (`host: polis`) since step 4, Agora's, Seshat's and Loculus's since step 8. `services status` (step 7) asks every service, but routes come with the commands that need them; the rest are `unreachable` from outside until then (Services, above).
9. **Distribution.** Keramos is a private workspace package, as Faber is. How do people outside this repository install it: a package registry (`@aether-os/keramos` on npm or GitHub's registry), single-file binaries, or both? It doesn't affect the code. The workspace already keeps packages publishable (root `../CLAUDE.md`).

## Roadmap

Foundation first, each step usable on its own:

1. **Bootstrap (built):**
   - the package in the workspace (`pnpm-workspace.yaml`), `keramos --version` and `--help`;
   - the command registry with "not implemented yet" (exit code 2) for declared commands;
   - output (text and JSON) and exit codes;
   - CI coverage through the affected filter like every package.
2. **Configuration and context (built):**
   - the global file and profiles, `config get` / `set` / `unset` / `list`, `profile list` / `create` / `use` / `delete`;
   - `keramos.yaml` and the resolution order, with tests for every precedence.
3. **Authentication (built):**
   - the `keramos` client in Pistis (and Faber's `PISTIS_CLIENTS`);
   - `account login` / `logout` / `whoami` / `status`;
   - the credential store, refresh and `KERAMOS_API_KEY`.
4. **Organizations (built):** `organization list` / `show` / `use` / `create`, Polis's generated client and problem details, slugs resolved for every command and `account login`, tokens per organization.
5. **Local workspace (built):** `workspace init`, Polis's project list in its client.
6. **Projects (built):** `project create` / `list` / `show` / `use` / `archive`.
7. **Clients (built):** generation from the contracts for the services the next steps need (Polis's came with step 4), and `services list` / `status`.
8. **Agents and knowledge (built):**
   - `agent create` / `list` / `show` / `publish` / `deprecate` / `archive` / `run` (Agora's standalone deprecation added for it);
   - `knowledge search` / `ingest`;
   - Faber's routes for Agora, Seshat and Loculus.

Then the later resources (tasks, automations, work, policies, files, keys and budgets) as people need them.

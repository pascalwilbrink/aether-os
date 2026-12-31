# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Faber

Faber is Aether-os's **deployment generator**: a command-line tool that writes, for each service, a **Pulumi TypeScript program** that deploys it (its container, database, message-bus access, secrets, configuration, routes and migrations), plus one program for the platform they share. *Faber* is Latin for "maker, craftsman": the smith who makes the tools, beside Hephaestus who does the work.

Package: **`@aether-os/faber`** (a CLI, `faber`, and the Pulumi components the generated programs use), in `faber/`.

Status: **roadmap steps 1 to 4 built, except deploying anything.**

- `faber init`, `faber check`, `faber list`, `faber image`, `faber generate` and `faber diff` work.
- Every NestJS service has a reviewed `faber.yaml`, and its `Dockerfile` is written by `faber image` from one template. Iris and Atlas have one too (`kind: next-app`, written by hand; their Dockerfiles stay hand-written).
- The components (`@aether-os/faber/components`) and **two targets**, `docker` (plain Docker on one host) and `kubernetes`, tested under Pulumi's mocks.
- `faber generate` asks which target to deploy with (or takes `--target`) and keeps the answer in `deploy/settings.yaml`. `deploy/` (`@aether-os/deploy`, a workspace package type-checked by `pnpm build`) holds the platform and **every** described service and app, on the `docker` target.
- Step 4: Pistis's `PISTIS_CLIENTS` from every descriptor (written into Pistis's program), the **shared OPA** on both targets, **RustFS** for Loculus's files (Proposal), and Iris's and Atlas's routes, clients and links (`IRIS_URL` from Iris's route).
- NestJS services **load their own secrets** from OpenBao when they start (Krepis's `loadOwnSecrets`): their programs carry only paths and how they sign in (a service account on Kubernetes, their own token on Docker), and BOOTSTRAP.md makes a policy per service (Proposal; Decisions: Secrets).
- CI runs `faber check` (`../.github/scripts/faber-check.sh`), which fails on a Dockerfile edited by hand and on a generated file that's out of date.
- **LiveKit** for Synaxis's rooms in the platform on both targets (Proposal, 2026-12-29), and **Echo** described as a `python-app` (its variables from `config/env.schema.json`; open question 15).
- **Mobile apps** (Proposal, 2026-12-30): `apps/<app>/faber.yaml` with `kind: mobile-app` (The descriptor, Mobile apps), only a native Pistis client in `PISTIS_CLIENTS`; the Android companion app's (`../docs/push.md`).
- **Backups** (Proposal, 2026-12-29, `../docs/backups.md`): with `aether:backup`, Postgres to an off-site bucket (CloudNativePG's Barman on Kubernetes, `pg_basebackup` on Docker), Loculus's files copied and OpenBao (now on Raft) snapshotted hourly, `deploy/platform/RESTORE.md`, the restore's runbook, and `deploy/platform/drill.sh`, the restore drill as one command (open question 19), and the **erasure ledger** for Pistis and Polis (`ERASURE_LEDGER_*`, its own key `aether:backup.ledgerAccessKeyId`).
- **Not done:** nothing has been deployed. This repository's sandbox can't install Pulumi or reach the Helm repositories, so neither target has run `pulumi up` (open questions 6 to 9, 12 and 13). Echo's Dockerfile and the all-in-one `Dockerfile` at the root are still written by hand.

The design below is the starting point.

- Statements without a marker are **decided** with the platform's owner: Faber generates deployments for the existing services; targets are pluggable, chosen when generating (plain Docker or Kubernetes; Kubernetes, Helm and kind are optional); plain Pulumi resources; on Kubernetes, Postgres and RabbitMQ in the cluster through operators; state in Pulumi Cloud; one shared deployment; one shared OPA; no release workflow; nothing deployed for Hephaestus's sandboxes; Pistis's clients written centrally; OpenBao bootstrapped by a person following Faber's instructions.
- **(Proposal)** marks a recommendation to confirm, or build in its smallest form.
- **Open questions** are near the end. Don't settle them silently in code.

Read the root `../CLAUDE.md` first, then `../docs/engineering.md` (Configuration and secrets, Health checks, Databases), which the deployments must respect.

## Commands

```bash
pnpm --filter @aether-os/faber build      # then, from anywhere in the repository:
node faber/dist/cli.js list               # the services with a descriptor (--order: the order to deploy them in)
node faber/dist/cli.js check [service…]   # every descriptor, or these; the services must be built (pnpm build)
node faber/dist/cli.js init <service>     # a first faber.yaml (--host <host> or --internal); refuses to overwrite one
node faber/dist/cli.js image [service…]   # every described service's Dockerfile, or these
node faber/dist/cli.js generate [service…] [--all] [--target docker|kubernetes]
                                          # deploy/platform and these services' programs (none named: those generated before)
node faber/dist/cli.js diff [service…] [--all] [--target docker|kubernetes]
                                          # what generate would change, as a unified diff; writes nothing
pnpm --filter @aether-os/deploy build     # type-checks the generated programs against the components
pnpm --filter @aether-os/faber test       # the commands on a fake workspace
```

## Why

The platform has no way to ship it: no images, no Kubernetes manifests or Helm charts, no infrastructure code, no release workflow. Every service is alike enough (NestJS on Krepis, Postgres with migrations, RabbitMQ through the outbox, Pistis tokens, `/health`, OpenTelemetry, a port) that writing fifteen deployments by hand would mean fifteen copies of the same decisions drifting apart. Faber makes those decisions once, as Pulumi components, and writes each service's program from what the repository already says about it.

## Decisions

| Question | Decision |
|---|---|
| **What Faber makes** | **Deployments of the existing services**, not new services and not generic Pulumi projects. One Pulumi program per service (`deploy/services/<service>/`) and one for the shared platform (`deploy/platform/`). |
| **Generate, don't deploy** | Faber **writes code**; people and CI run Pulumi (`pulumi preview`, `pulumi up`) on it. Faber holds no cloud credentials and keeps no state: Pulumi's stacks do. |
| **Thin programs, logic in components** | A generated program is short: it reads the service's descriptor and calls Faber's components (`AetherService`, `ServiceDatabase`, …). How a service is deployed lives in the components, versioned and tested once; regenerating a program rarely changes more than its descriptor. |
| **Pluggable targets** | The components speak an abstract model (a workload, a database, a bus account, secrets, a route, a migration job). A **target** turns it into real resources: **`docker`** (plain Docker on one host, no Kubernetes, Helm or kind) and **`kubernetes`** (Pulumi's Kubernetes provider: portable across clouds and local clusters); AWS, Azure and others are later targets behind the same interface. **`faber generate` asks which** (or takes `--target`) and keeps the answer in `deploy/settings.yaml`; the platform's program is generated for it, and service programs follow the platform's target (its output), so they don't name one. |
| **Committed output** | `deploy/` is committed and reviewed like code. Generated files say so in their header; `faber check` (in CI) fails when they differ from what Faber would write, as `pnpm generate:api` does for the contracts. |
| **The descriptor is the source** | Each service has a **`faber.yaml`** next to its `package.json`: what Faber can't infer, and what a person decided (resources, replicas, which services it calls, its route). `faber init` writes the first one from the repository; people edit it. |
| **Secrets** | Never in the descriptor, the generated code or plain Pulumi config. **OpenBao** is the store (`../docs/engineering.md`); a deployment references paths. Services read tenants' secrets from OpenBao (Krepis's `SecretStore`: provider keys, the GitHub App, tool credentials), and a NestJS service **loads its own** (its `secrets`; Pistis's every client's) when it starts, before its configuration is validated (Krepis's `loadOwnSecrets`, `../krepis/CLAUDE.md`): the target sets only `OPENBAO_ADDR`, `OPENBAO_SECRETS` (`NAME=path,…`) and how it signs in. **(Proposal)** On Kubernetes its own `ServiceAccount` and Kubernetes auth (`OPENBAO_ROLE`, a role and policy per service, BOOTSTRAP.md step 4), so no value passes through Pulumi; on Docker (no pod identity) its own token, read by Pulumi from `platform/services/<service>/openbao-token`, the one value it still passes. Iris's and Atlas's secrets (Next.js apps, no Krepis) are still the target's secret objects (External Secrets; Pulumi on Docker), as are the database and RabbitMQ passwords in `DATABASE_URL` and `RABBITMQ_URL`, which the deployment makes. Pulumi's own encrypted config only for the platform's bootstrap secrets. |
| **Migrations first** | Each release runs the service's migrations (`pnpm migration:run`, the compiled data source) as its own step before the new version takes traffic, never at application start (`../docs/engineering.md`, Databases). |
| **Health** | Liveness on `/health/live`, readiness on `/health` (Krepis's `HealthModule`), for every service and Iris and Atlas. |
| **Plain Pulumi resources** | The Kubernetes target creates Deployments, Services and the rest directly with Pulumi's Kubernetes provider. **No Helm charts** generated or installed for the services (the operators below may come from their own charts, installed by the platform program). |
| **Databases and the bus beside the services** | On Kubernetes, Postgres and RabbitMQ run **in the cluster through operators**: CloudNativePG (one Postgres cluster, a database and role per service, as locally) and the RabbitMQ Cluster Operator. The platform installs the operators (Helm charts, the RabbitMQ operators' manifests) **only when asked** (`aether:installOperators`, default true); a cluster that has them already sets it to false. On Docker they're containers on the platform's network (`pgvector/pgvector`, `rabbitmq`), each service's role and user made by a one-shot container. Managed databases stay possible as another target's choice, not the default. |
| **State** | Stacks keep their state in **Pulumi Cloud** (`pulumi login`), one organization for the platform; stack references name it. |
| **One shared deployment** | Every organization uses **the same deployment**: the services are multi-tenant (Polis's organizations, tokens scoped to one organization), so there are no per-customer stacks. A stack is an environment (`dev`, `staging`, `prod`), never a tenant. |
| **One shared OPA** | The platform runs **one OPA** (replicated behind one service) that every service asking for policy decisions calls (`OPA_URL`; Hephaestus today), not a sidecar per service. It pulls Themis's one bundle (`GET /v1/bundles/aether`, its own `oauth2` client-credentials token from Pistis over https, `persist` so a restart without Themis keeps the last one; `../infra/opa/config.yaml` is the local equivalent). Fails closed as today: if it's unreachable, agents stop. Built: a container on Docker, a StatefulSet (2 replicas, `aether:opaReplicas`, a volume each, ready once it has a bundle) on Kubernetes, its configuration from `opaConfig` (`src/components/target.ts`) with the client secret from OpenBao in its environment (`OPA_CLIENT_SECRET`). The platform starts it once OpenBao is bootstrapped **and** routes have TLS (OPA asks for tokens only over https); before that `OPA_URL` is `NotDeployable`, so Hephaestus waits. |
| **Rooms' media server** (Proposal) | **LiveKit** in the platform on both targets (`livekit/livekit-server`), for Synaxis's rooms and Echo, read from **Synaxis's descriptor** as RustFS is from Loculus's: its API key's name from `config.LIVEKIT_API_KEY` (a key's name, so not taken for a secret), its secret from the path Synaxis reads (`secrets.LIVEKIT_API_SECRET`), its webhooks to Synaxis inside the deployment (`/v1/livekit/webhook`). One public host, `rooms` (signalling over the ingress, `wss://rooms.<domain>`), which is `LIVEKIT_URL`, a platform variable for whoever reads it (Synaxis, Echo; left out while there are no rooms, so they deploy without). Media can't go through an HTTP ingress: TCP 7881 and UDP 7882 (one port, LiveKit's single-port mode) on the host itself, its public address found by STUN (`use_external_ip`). On Docker a container with those ports published; on Kubernetes one replica on the host's network (`hostNetwork`, LiveKit's advice), recreated rather than rolled. Configuration through `LIVEKIT_CONFIG` (`livekitConfig`, `src/components/target.ts`) and the key through `LIVEKIT_KEYS`, its secret from OpenBao (read by Pulumi on Docker, External Secrets on Kubernetes). Started once OpenBao is bootstrapped. Single node: no Redis, so no egress (rooms' recordings) yet, and no TURN (open question 17). |
| **Loculus's storage** (Proposal) | **RustFS** in the platform on both targets, as locally (open question 3): its access key's id from Loculus's `config.S3_ACCESS_KEY_ID`, its secret from the path Loculus reads (`secrets.S3_SECRET_ACCESS_KEY`), a public host `files` for signed URLs (`S3_PUBLIC_ENDPOINT`; no body size limit on nginx) and an internal address (`S3_ENDPOINT`), both platform variables. Started once OpenBao is bootstrapped. A target's own storage (S3, Blob Storage) can replace it later. |
| **Backups** (Proposal) | `../docs/backups.md` decides what and why; Faber builds it once OpenBao is bootstrapped and `aether:backup` names a bucket (`BackupSpec`: `endpoint`, `bucket`, `region`, `accessKeyId`, `prefix`, `retentionDays` 35, `intervalHours` 6), its secret key at `platform/backups/secret-access-key` (BOOTSTRAP.md). **Kubernetes:** the `Cluster`'s Barman `backup` (WAL archived at least every 5 minutes, `archive_timeout`; retention), a daily `ScheduledBackup`, credentials from an ExternalSecret and a plain Secret (the key id), and a `files-backup` CronJob (rclone, hourly, never twice at once). **Docker:** `aether-postgres-backup` (the Postgres image running `pg_basebackup` every `intervalHours` over Postgres's socket, a volume the two share, which its `pg_hba.conf` trusts for replication, so no network access is opened) and `aether-backup-upload` (rclone: moves finished base backups to the bucket, writes `latest.json`, deletes those past the retention, copies Loculus's bucket). **OpenBao's snapshots** (step 2): OpenBao on integrated storage (Raft, one node; `openbaoConfig`) on both targets, an hourly `bao operator raft snapshot save` signed in as `openbao-snapshot` (a policy reading only `sys/storage/raft/snapshot`, BOOTSTRAP.md): on Kubernetes an `openbao-snapshot` CronJob (its own service account, Kubernetes auth, then rclone to the bucket), on Docker `aether-openbao-snapshot` (a periodic token Pulumi reads from `platform/backups/openbao-token`) and the uploader. Shell loops in `src/components/target.ts` (`baseBackupLoop`, `uploadLoop`, `filesCopyCommand`, `openbaoSnapshotLoop`). `faber generate` writes `deploy/platform/RESTORE.md` beside BOOTSTRAP.md: the steps for the target and the deployment's databases; and **`deploy/platform/drill.sh`** (`src/drill.ts`, `drill.spec.ts` runs the Docker one against stand-ins for `docker` and `rclone`): the newest backups restored into throwaway copies beside the live platform (`aether-drill-*` containers without a network on Docker; a CloudNativePG cluster `aether-drill` recovered from the live one's Barman store and an `aether-drill-openbao` pod on Kubernetes), every database, a sample of Loculus's files and OpenBao's snapshot checked, the report written to the bucket's `drills/`. A person or their scheduler runs it, never Faber. **The erasure ledger** (step 4): with `aether:backup.ledgerAccessKeyId` (a key of its own, BOOTSTRAP.md asking that it may only write under `<prefix>erasures/`) and OpenBao bootstrapped, the platform offers `erasureLedger` (`erasureLedger()`, `src/components/target.ts`), and a service reading Krepis's `ERASURE_LEDGER_*` (Pistis, Polis) gets the bucket, prefix, region and key id as values and the secret key through `OPENBAO_SECRETS` (`platform/backups/ledger-secret-access-key`, in their BOOTSTRAP policies whether or not a stack has a ledger); without one they're left out and the services keep no ledger. `RESTORE.md`'s step 2 lists the ledger's objects from the moment on (`rclone lsf` and `cat`), the damaged databases' queries kept as the fallback. |
| **No release workflow** | Faber adds **no** workflow to `.github/workflows/`: building and pushing images and running `pulumi up` stay outside the repository's CI (by hand, or the operator's own pipeline). CI only runs `faber check`. |
| **Hephaestus's sandboxes** | Faber **deploys nothing** for them. In production they're expected to be **Docker's sandboxes** (microVM-backed, run by Docker, outside the cluster); Hephaestus's descriptor sets its sandbox driver and the OpenBao path of the provider's credentials, and that's all. The Kubernetes target never gives Hephaestus the Docker socket. |
| **Pistis's clients, centrally** | `faber generate` writes Pistis's `PISTIS_CLIENTS` from every descriptor's `pistisClient` into **Pistis's program** (`deploy/services/pistis/index.ts`, the clients listed without secrets; Iris's and Atlas's with redirect URIs from their routes, built at deploy time from the stack's domain; the platform OPA's; and Keramos's, `KERAMOS_CLIENT` in `src/components/clients.ts`, a native public client redirecting to `http://127.0.0.1/callback` on any port, `../keramos/CLAUDE.md`), each service client's secret from OpenBao (`platform/pistis-clients/<client>`, the path its own descriptor reads). Other programs register nothing in Pistis; adding a client means regenerating and deploying Pistis. |
| **Bootstrapping OpenBao** | A **person** does it, following the instructions Faber writes (Bootstrapping OpenBao, below). Faber never initializes, unseals or fills OpenBao itself. |
| **Images** | One image per service, built from the workspace (Krepis injected, the service's `dist/`, production dependencies only). Faber writes the Dockerfile too (`faber image`), from one template, so images stay alike: the hand-written ones (`../polis/Dockerfile` and the others) are that template, and `faber image` must reproduce them, then own them. Building and pushing is done outside this repository's CI (No release workflow). |

## The descriptor

`<service>/faber.yaml` (Proposal: the shape, kept small):

```yaml
# Written by `faber init polis`, then edited. Validated by `faber check`.
service: polis
kind: nest-service          # nest-service | next-app | python-app (mobile-app: apps/<app>/faber.yaml, below)
port: 3001
image: aether-os/polis      # the registry comes from the stack
replicas: { min: 2, max: 4 }
resources: { cpu: 250m, memory: 512Mi }
database: polis             # its own Postgres database; omit for none
bus: true                   # a RabbitMQ account (exchanges and queues are declared by the service itself)
pistisClient: polis         # its own Pistis client (client credentials), if it has one; or
                            #   { id, permissions: [platform:read, model:invoke], tokenExchange: [task-token] }
                            #   (default permissions: platform:read; an app's is public, id only)
calls: [pistis]             # other services it calls: their URLs become *_URL variables
route:                      # omit for internal-only services
  host: api                 # under the stack's domain
  path: /polis
config:                     # non-secret variables the stack can't derive
  OUTBOX_RELAY_INTERVAL_MS: "1000"
secrets:                    # environment variables filled from OpenBao paths
  PISTIS_CLIENT_SECRET: platform/pistis-clients/polis
build:                      # what its image adds to the template (faber image); omit for nothing
  notes: [...]              # extra lines for the Dockerfile's header
  packages:                 # Debian packages in the runtime image: name → why
    git: clones task repositories (Hephaestus)
  files:                    # the service's directories copied beside dist/: path → why
    policies: the base policies (Themis)
  tools:                    # binaries copied from another image to /usr/local/bin/<name>
    opa: { image: openpolicyagent/opa, version: 1.4.2, variant: static, path: /opa, why: … }
```

Every reason (`why`) becomes a comment above what it explains in the Dockerfile. A tool's version becomes the `<NAME>_VERSION` build argument's default (`ARG OPA_VERSION=1.4.2`).

**Apps** (`kind: next-app`, Iris and Atlas): written by hand (`faber init` writes NestJS services' only). A Next.js app reads its configuration at request time and has no schema to import, so Faber takes its variables from the app's **`.env.example`**: one set there is needed in production, one commented out (`# NAME=`) is optional. An app has no database, bus or `build`, needs a `route`, and its `pistisClient` is an id (a public client: code flow, redirect `<its URL>/auth/callback`). Its environment: `NODE_ENV`, `PORT`, `PISTIS_ISSUER`, `<APP>_CLIENT_ID`, `<APP>_URL` (its route), its calls' URLs, `config` and `secrets` (no `LOG_FORMAT` or telemetry: apps don't read them). A **call to an app** gives its public address (Proxenos's and Kerykes's `IRIS_URL`, Iris's `ATLAS_URL`): a link, not a dependency, so `faber list --order` ignores it.

**Python apps** (`kind: python-app`, Echo; Proposal, open question 15): written by hand too. Faber reads the variables from the app's **`config/env.schema.json`** (the JSON Schema `pnpm env:sync` reads; a variable in `required` is needed, the others optional or defaulted), and checks values for type, `uri`, bounds and length. Its Dockerfile is hand-written (uv), so `faber image` leaves it and `faber check` only wants it there; no `build`. It runs its image's own command; its `secrets` come from the target's secret objects like an app's (it doesn't load its own: that's Krepis's); its `pistisClient` can have permissions (Echo's `echo`, `platform:manage`). A **call to a Python app** orders nothing in `faber list --order`: it's a worker asked for work at run time, which its callers do without (Synaxis and Echo call each other). A package is one when it has a `pyproject.toml`.

**Mobile apps** (`kind: mobile-app`, the Android companion app; Proposal, 2026-12-30, `../docs/push.md`): an app that deploys nothing and isn't a workspace package (`../docs/push.md`, open question 5), so its descriptor is small and lives at **`apps/<app>/faber.yaml`** (`zMobileAppDescriptor`, `readMobileApps`): `service` (its directory), `kind: mobile-app`, `pistisClient` (an id), `appLinks` (the `next-app` whose host verifies its App Links, Iris) and an optional `redirectScheme` (a reverse-domain custom scheme, for builds without verified links). All Faber does with it is Pistis's client: a native public client (`application_type: native`, code flow, refresh tokens, no secret) whose redirect URI is `<that app's URL>/app/oauth/callback` (and `<scheme>:/oauth/callback` with `redirectScheme`), written into Pistis's program with the others. `faber check` (with no services named) checks that `appLinks` names a described app with a route; `faber list` shows it. `apps/android/faber.yaml` is the companion app's (`aether-android` on Iris, no custom scheme in a deployment). The app's package name and signing certificates are Iris's configuration (`ANDROID_APP_*`, its `assetlinks.json`), set per deployment.

**What `faber init` infers** (Proposal):

- `port` and every variable from the service's **validated environment** (`libs/core/src/config/env.ts`): Faber imports the built schema (`dist/libs/core/src/config/env.js`, so the service must be built) and asks each field what it does without a value: refused is required, a value is its default, nothing is optional. That's exact for what Faber needs and works with any Zod copy, so it's used rather than `toJSONSchema`. Variables with a known meaning are **derived**, not written (`src/derived.ts`): `NODE_ENV` (production), `PORT`, `PISTIS_ISSUER`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `LOG_FORMAT`, `OPA_URL`, `OPENBAO_ADDR` and `OPENBAO_TOKEN`, `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` (the platform's), `LIVEKIT_URL` (the platform's rooms), `ERASURE_LEDGER_*` (the platform's backups, Krepis's erasure ledger), `DATABASE_URL` (`database`), `RABBITMQ_URL` (`bus`), `PISTIS_CLIENT_ID` (`pistisClient`; an app's `<APP>_CLIENT_ID`), `PISTIS_CLIENTS` (Pistis's, from every descriptor), an app's own `<APP>_URL` (its route), and `<SERVICE>_URL` for each service or app in `calls`.
- `database` (named after the service) from a `migration:run` script; `bus` from the `RABBITMQ_URL` variable; `pistisClient` from `PISTIS_CLIENT_ID`'s default; `calls` from the `<SERVICE>_URL` variables naming another service or app, required or optional; `kind` from the dependencies (Nest or Next.js; only Nest for now).
- Variables whose names end like a secret's (`*_SECRET`, `*_PASSWORD`, `*_TOKEN`, `*_KEY`, `*_KEYS`) and that have no default go under `secrets` with a suggested OpenBao path (`platform/pistis-clients/<client>` for `PISTIS_CLIENT_SECRET`, `platform/services/<service>/<variable>` otherwise), never a value. `ACCESS_TOKEN_TTL_SECONDS` or `GITHUB_APP_SECRET_PATH` aren't secrets.
- It asks (`Prompts`) for a public host (`--host`, or `--internal` for none) and the value of any other required variable; in CI an unanswered question is an error. Optional variables left unset, and defaults that point at `localhost`, are listed as comments at the end of the file. Krepis's `PISTIS_JWKS` (tests and offline development) is left out.
- Defaults to review: 2 to 4 replicas, `250m` CPU, `512Mi` memory.

**What `faber check` verifies** (`src/check.ts`; for an app, against its `.env.example`, and its hand-written Dockerfile only for being there): the descriptor's schema (strict: an unknown key is an error); `service` is its directory; every name in `config` and `secrets` is a variable the service reads, in one of them only, not derived, not development-only, and no secret-looking name in `config`; `database`, `bus` and `pistisClient` set exactly when the service reads `DATABASE_URL`, `RABBITMQ_URL`, `PISTIS_CLIENT_ID`; every `calls` entry is another service with a descriptor whose `<SERVICE>_URL` the service reads. Then the **service's own schema parses the environment the deployment would give it**: derived variables as samples (`http://opa:8181`, …), `config` as written, secrets as placeholders (only their presence counts: their format isn't known until deploy time), so a missing required variable or an invalid value fails here rather than at startup, with the fix (`add beta to calls`, `set it in config or secrets`). Zod runs a schema's cross-field rules (`refine`, `superRefine`) only once every field is valid, so those show up after the field errors are fixed. Then the **image**: each `build.files` directory exists in the service, and its `Dockerfile` is byte for byte what `faber image` writes. A missing or hand-edited one fails, and the fix is to change the descriptor's `build` (or the template) and run `faber image` again. Warnings (not failures): a variable left at a `localhost` default. Then, once `deploy/settings.yaml` exists, the generated files under `deploy/` (The CLI).

**In CI** (`../.github/scripts/faber-check.sh`, after the Build step): the selected services with a descriptor; when Faber itself is selected (or everything is), every descriptor, building the services that aren't built yet.

## The generated programs

```
deploy/                     # @aether-os/deploy: one workspace package (package.json, tsconfig.json by hand)
  settings.yaml             # generated: the target faber generate was told
  platform/                 # shared: Postgres, RabbitMQ, OpenBao, the ingress (Traefik on Docker),
    Pulumi.yaml             #   operators on Kubernetes when asked; once OpenBao is bootstrapped,
                            #   the shared OPA (with TLS) and RustFS
    index.ts                # generated: deployPlatform({ target, pistisHost, databases, themisPort, storage })
    BOOTSTRAP.md            # generated: the person's steps for OpenBao (below)
    RESTORE.md              # generated: the person's steps to restore from backups (../docs/backups.md)
    drill.sh                # generated: the restore drill, run by a person (bash drill.sh)
  services/                 # every described service and app (faber generate --all)
    polis/
      Pulumi.yaml           # project polis; stacks dev, staging, prod
      index.ts              # generated: deployService({ service, uses }), one AetherService
    pistis/index.ts         #   …and Pistis's lists every client: deployService({ …, pistisClients })
```

- **Service programs** read the descriptor from the workspace when Pulumi runs them (`deployService`, from the working directory) and the platform's outputs through a Pulumi `StackReference` (`aether:platformStack`, `<pulumi-org>/platform/<stack>`, in Pulumi Cloud; one output, `platform`): the target, the Postgres and bus hosts, OpenBao, the Collector's endpoint, Pistis's issuer, the domain. `uses` lists the platform's variables the service reads (`PISTIS_ISSUER`, `OPA_URL`, `OPENBAO_ADDR`, `OPENBAO_TOKEN`, `PISTIS_CLIENTS`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`), from its built schema (an app's `.env.example`), so only those are set. Services' URLs for `calls` come from the target (an in-cluster DNS name on Kubernetes, the container's alias and port on Docker); an app's is its public route.
- **Stack config** (`aether:`; no secrets): service stacks `platformStack`, `registry` (`ghcr.io/pascalwilbrink/aether-os`), `imageTag`; the platform `domain`, `otlpEndpoint`, `openbaoBootstrapped`, and per target: Docker `tlsEmail` (Let's Encrypt through Traefik; none: plain http), `openbaoExternalAddr`; `backup` (an object, `BackupSpec`, with `ledgerAccessKeyId` for the erasure ledger; none: no backups); Kubernetes `namespace`, `ingressClass`, `tlsIssuer`, `installOperators`, `postgresInstances`, `postgresStorage`, `postgresImage`, `rabbitmqReplicas`, `openbaoStorage`, `opaReplicas`, `storageSize`, `versions`. The Collector isn't deployed: `otlpEndpoint` names one the operator runs (none: no telemetry; open question 14).
- **One stack per environment** (`dev`, `staging`, `prod`) per program. A **local** stack (Docker on the developer's machine, or a local cluster) replaces nothing in `docker-compose.yml`, which stays the way to develop.
- **(Proposal)** a deployment runs `platform` first, then the services in dependency order (Pistis and Polis first, from `calls`), each after its migrations; `faber list --order` prints that order for whoever runs it.

## Components and targets

**Components** (`@aether-os/faber/components`, Pulumi `ComponentResource`s):

| Component | Makes (abstractly) |
|---|---|
| `AetherService` | The service or app: its `Route`, `ServiceDatabase`, `BusAccount`, `ServiceSecrets`, `MigrationJob` and `Workload`, from a descriptor and the platform's outputs (an app runs its image's own command, no migrations) |
| `ServiceDatabase` | A database and its own role on the platform's Postgres (the database name of `../infra/postgres/init/`), the `DATABASE_URL` as a secret |
| `BusAccount` | A RabbitMQ user limited to the service's own exchange (`<service>.events`, `.commands`) and queues (`<service>.*`) |
| `ServiceSecrets` | A NestJS service's OpenBao identity and the paths it loads (`OPENBAO_SECRETS`); an app's secret variables, from OpenBao paths |
| `MigrationJob` | The image run once with `migration:run`, before the workload rolls out |
| `Workload` | The container: image, replicas, resources, environment, probes, non-root, read-only root filesystem |
| `Route` | Its host and path through the platform's ingress, with TLS |
| `Platform` | The shared stack's pieces (`deploy/platform`), with the shared OPA, RustFS and LiveKit |

**Targets** implement one interface (`src/components/target.ts`, `ServiceTarget { database(), busAccount(), secrets(), openbaoIdentity(), serviceUrl(), route(), migrationJob(), workload() }`), and each has a platform component (`DockerPlatformComponent`, `KubernetesPlatformComponent`) whose outputs every service reads. Code: `components/model.ts` (the abstract model: `PlatformOutputs`, `EnvVar`, `WorkloadSpec`), `environment.ts` (a service's environment from its descriptor, `NotDeployableError` for what the platform can't give yet: secrets before OpenBao is bootstrapped, `OPA_URL` before the OPA runs, `S3_*` before the storage does), `clients.ts` (Pistis's clients: `pistisClients`, and `PISTIS_CLIENTS` as a template whose `{CLIENT_SECRET_<ID>}` placeholders Pistis fills when it starts, from the client secrets it loads: `OPENBAO_TEMPLATES`), `service.ts` (`AetherService`), `programs.ts` (`deployService`, `deployPlatform`), `docker.ts`, `kubernetes.ts`; tests in `components.spec.ts`.

| Target | Workload | Postgres | RabbitMQ | Secrets | Route | Status |
|---|---|---|---|---|---|---|
| `docker` | a container per minimum replica (`<service>-<n>`, the alias `<service>`), the migrations a container run once first | `pgvector/pgvector` container; role and database made by a one-shot `psql` | `rabbitmq` container; user and permissions through the management API (one-shot `curl`) | a NestJS service loads its own; its token (and an app's secrets) read by Pulumi from OpenBao (`BAO_TOKEN`), kept encrypted in its state, set as the containers' environment | Traefik labels (Let's Encrypt with `tlsEmail`) | **Built, not deployed** |
| `kubernetes` | Deployment, Service, HPA (when max > min), PodDisruptionBudget (min > 1), NetworkPolicy, a migration Job per image | CloudNativePG's `Database`; roles in the platform's `Cluster` | the topology operator's `User` and `Permission` | a NestJS service loads its own, signing in with its `ServiceAccount` (Kubernetes auth); an app's from External Secrets (`ClusterSecretStore` `openbao`) | Ingress, cert-manager's issuer | **Built, not deployed** |
| `aws` | ECS on Fargate | RDS | Amazon MQ (RabbitMQ) | Secrets Manager, synced from OpenBao, or OpenBao directly | Later |
| `azure` | Container Apps | Azure Database for PostgreSQL | a RabbitMQ in Container Apps, or a managed one | Key Vault, synced from OpenBao | Later |

A component never names a provider; a target never knows about a particular service. Adding a target is adding one implementation, with its own tests.

## The CLI

| Command | Does |
|---|---|
| `faber init <service>` | Writes `<service>/faber.yaml` from the repository (above). Refuses to overwrite one, and an app (write its descriptor by hand). |
| `faber generate [<service>…] [--all] [--target <target>]` | Writes `deploy/settings.yaml`, `deploy/platform/` and `deploy/services/<service>/` for the services named (every described one with `--all`; none named: those generated before). The target comes from `--target`, else `deploy/settings.yaml`, else a question (`Prompts.select`: plain Docker or Kubernetes; in CI an error). Output matches Prettier (`deploy/.prettierrc`). |
| `faber image [<service>…]` | Writes the service's `Dockerfile` from the template and its descriptor's `build` (every described service when none is named), leaving a current one alone, and an app's (hand-written) too. The root `.dockerignore` is shared and stays hand-written. |
| `faber check [<service>…]` | Validates descriptors against the services, and fails when generated files are out of date: with services named, their programs; with none, all of `deploy/`, the platform's program (which reads every service's build) and programs left for a service without a descriptor. CI runs it, all of it when Faber, `deploy/` or a `faber.yaml` changed. |
| `faber diff [<service>…] [--all] [--target <target>]` | What `generate` would change, as a unified diff (`--- a/deploy/…`, `+++ b/deploy/…`, hunks with three lines of context; a new file from `/dev/null`), without writing anything. The same services as `generate`; the target from `--target`, else `deploy/settings.yaml` (never asked: without either it's an error), so `--target kubernetes` shows what switching target would change. Notes programs left for a service without a descriptor, and prints `No changes under deploy/` when there are none. Always exits 0: `faber check` is the gate. |
| `faber list` | The services with a descriptor, their kind, port, database and calls. |

It reads the workspace from `pnpm-workspace.yaml`. It never calls a cloud, never runs Pulumi, and never reads a secret.

**Code** (`src/`): `cli.ts` (the bin; Faber's own errors print as a message, exit 1), `program.ts` (the commands), `workspace.ts` (packages and their kind), `descriptor.ts` (`zDescriptor`, reading, writing deterministically: keys in the schema's order, `config` and `secrets` sorted), `environment.ts` (a service's built `zEnv`), `derived.ts` (derived variables, secret names, suggested paths), `init.ts`, `check.ts`, `image.ts` (`renderDockerfile`: the template, its comments wrapped at 76 columns), `order.ts` (`list --order`: each service after those it calls, ties by name, a cycle is an error), `generate.ts` (what `faber generate` writes: the settings, the programs, BOOTSTRAP.md), `diff.ts` (`unifiedDiff`, for `faber diff`: a line diff, no dependency), `prompts.ts`, `components/` (above). Tests (`pnpm test`): `diff.spec.ts` the unified diffs; `faber.spec.ts` runs the commands on a fake workspace (`fixture.ts`, real Zod schemas under the fixture's `dist/`, in `node_modules/.cache`) with snapshots of what `init` and `image` write; `program.spec.ts` the command line itself.

**Faber is not a NestJS service:** a plain command-line tool, **commander** for commands, arguments and options, **inquirer** (`@inquirer/prompts`) for questions (`faber init` asks what it can't infer). Questions go through the `Prompts` interface: in a terminal they're inquirer's; without one (CI) nothing is asked and a missing answer is an error, so every command also takes its answers as arguments or options. No Nest, no database, no events.

## How it fits

- **Services:** each keeps its `faber.yaml`; nothing in a service's code depends on Faber.
- **Krepis:** its conventions (health endpoints, telemetry variables, the outbox's exchanges, the log format) are what the components rely on. A Krepis change to one of them is a Faber change too.
- **Pistis:** production clients come from `PISTIS_CLIENTS`, written centrally by `faber generate` into Pistis's program from the descriptors' `pistisClient`s, with secrets from OpenBao.
- **OpenBao:** the platform program deploys it; a person bootstraps it (below), with a policy per service and its role (Kubernetes) or token (Docker). Services read tenants' secrets from it (Krepis's `SecretStore`) and load their own configuration secrets from it when they start (Krepis's `loadOwnSecrets`).
- **OPA:** one shared OPA from the platform program; services that need decisions get its URL (`OPA_URL`), and Hephaestus's `POLICY_DRIVER=opa` points at it. This replaces the sidecar `../CLAUDE.md` once described.
- **Loculus:** its files in the platform's RustFS (Proposal), at `S3_ENDPOINT` inside and `S3_PUBLIC_ENDPOINT` (`files.<domain>`) for signed URLs.
- **Observability:** every NestJS workload gets `LOG_FORMAT=json`, and `OTEL_EXPORTER_OTLP_ENDPOINT` when the stack names a Collector (`aether:otlpEndpoint`; the platform doesn't run one, open question 14).
- **Hephaestus** is the exception: its sandboxes run outside the deployment (Docker locally, Docker's sandboxes in production, probably). Faber deploys nothing for them; Hephaestus's descriptor carries the driver and the credentials' OpenBao path.
- **Iris and Atlas** are `next-app`s (`ui/iris/faber.yaml`, `ui/atlas/faber.yaml`; hosts `app` and `admin`): no database or bus, a public route, their Pistis clients' redirect URIs from their route, readiness on `/health` (Atlas's added with step 4).

## Rules

- Generated programs contain no logic that isn't in a component: fix the component, then regenerate.
- No secret values anywhere Faber writes. A secret is a name and an OpenBao path.
- Deterministic output: the same descriptors give byte-identical files (sorted keys, no timestamps), so `faber check` works.
- Components are unit-tested with Pulumi's mocks (`pulumi.runtime.setMocks`): what each target makes for a descriptor. The CLI is tested on fixtures (a small fake workspace) with snapshots of what it writes.
- The CLI is TypeScript (ESM), commander and inquirer, in the workspace, with `bin: faber`; not NestJS.

## Bootstrapping OpenBao

Faber writes **`deploy/platform/BOOTSTRAP.md`** with `faber generate`, from the descriptors and the target: the steps a person follows once per environment, between the platform's first `pulumi up` (OpenBao running, sealed) and the services' first deployment, each as the `bao` command to run in OpenBao's container (`docker exec` or `kubectl exec`). Faber runs none of them. (Proposal: the steps.)

1. **Initialize** OpenBao (`bao operator init`) and keep the unseal keys and the root token offline, split between people. Never in Pulumi config, the repository or a chat.
2. **Unseal** it (`bao operator unseal`, the threshold of keys; again after every restart). Auto-unseal with a cloud KMS is a later choice per target.
3. **Enable the KV engine** (`secret/`, v2), which the services' paths live under, each value under `value`.
4. **Let the deployment read the platform's secrets**: on Kubernetes, Kubernetes auth and a role for External Secrets; on Docker, a token for the person who deploys (Pulumi reads the secrets with it, `BAO_TOKEN`). Then **a policy per NestJS service that loads secrets**, reading only its own paths (Pistis's: every client's), with a Kubernetes role of its name bound to its service account, or on Docker a periodic token of its own put at `platform/services/<service>/openbao-token`. With backups, the same for OpenBao's snapshots (`openbao-snapshot`, a policy reading only `sys/storage/raft/snapshot`; on Docker its token at `platform/backups/openbao-token`). The tenants' paths a service manages through its `SecretStore` (Pylon's, Hephaestus's, Proxenos's) are added by hand, from its `CLAUDE.md` (open question 1).
5. **Load the secrets**: every OpenBao path the descriptors name (`secrets`), the OPA's client secret and RustFS's key, in a table of path, service and variable. Pistis reads every client's secret inside `PISTIS_CLIENTS` (JSON), so each must be JSON-safe (`openssl rand -hex 32`). `faber check` keeps the list current; values never pass through Faber.
6. **Tell the platform**: `aether:openbaoBootstrapped true`, and `pulumi up` again, which starts RustFS and (with TLS) the OPA; until then a service with secrets refuses to deploy (`NotDeployableError`).
7. **Revoke the root token** (`bao token revoke`) and keep an admin path for people, through their own sign-in.
8. **Deploy the services** in the order `faber list --order` prints.

## Open questions

Raised by the first descriptors (step 1); none is settled in code:

1. **OpenBao access per service:** built as a Proposal: Krepis's `loadOwnSecrets` signs in with Kubernetes auth (`OPENBAO_ROLE`, the pod's service account) or a token of the service's own (Docker), and the token it gets is the one the `SecretStore` uses. Still open: the policies' tenant paths (Pylon's, Hephaestus's, Proxenos's) aren't in the descriptors, so BOOTSTRAP.md asks for them by hand (a descriptor field, `openbao: { manages: [...] }`?); a token reaching its maximum TTL isn't replaced (the service must restart); and the role's TTL and the Docker token's period (1 hour, 768 hours) are guesses.
2. ~~**Iris's address**~~: settled with step 4: `calls: [iris]` (a call to an app is its public address, a link).
3. **Loculus's storage:** built as a Proposal (Decisions: RustFS in the platform, `files.<domain>`). To confirm, or replace with the target's own (S3, Blob Storage); RustFS's user and data directory on Kubernetes (`runAsUser: 1000`) are unverified (open question 7).
4. **Hephaestus's sandboxes:** `SANDBOX_DRIVER` stays `none` (no agent version that needs a sandbox can run) until Docker's sandboxes have a driver (`../docs/missing.md`).
5. **Public routes:** the descriptors give Pistis (`auth`), Proxenos (`proxenos`, GitHub's webhooks), Hephaestus (`hephaestus`, the third-party API), Iris (`app`), Atlas (`admin`) and Loculus's storage (`files`) a host each; the rest are internal. Decided for Keramos (2026-12-30, `../keramos/CLAUDE.md`, Configuration): a host per service, each the service's name (Pistis's `auth`), so a service Keramos calls gets a `route` with the step that adds its commands.

Raised by the components and `faber generate` (step 3):

6. **Nothing deployed yet:** neither target has run `pulumi up`; the Pulumi CLI, the Helm repositories and GitHub's release downloads aren't reachable from where step 3 was built. The first real run (Docker on one host is the shortest) will find what the mocks can't.
7. **Pinned versions unverified:** `KUBERNETES_VERSIONS` (cert-manager, CloudNativePG, External Secrets, the RabbitMQ operators, OPA, RustFS), `DOCKER_IMAGES` and OpenBao's image were written from memory or copied from `docker-compose.yml`, not checked against the registries. CloudNativePG's default image (`ghcr.io/cloudnative-pg/postgresql`) has no pgvector, which Seshat needs: a pgvector image for the cluster, or `aether:postgresImage`?
8. **Docker's secrets in Pulumi's state:** narrowed: a NestJS service loads its own secrets now, so Pulumi reads and passes only its OpenBao token (and Iris's and Atlas's secrets), which are in the stack's state (encrypted by Pulumi Cloud) and in `docker inspect`. Acceptable for one host, or should a token be delivered another way (a file, a wrapped token)?
9. **TypeScript ESM programs:** the generated programs are ESM TypeScript with top-level `await` (`"type": "module"` in `deploy/`). Pulumi's Node.js runtime runs those with its TypeScript support, untested here; if it can't, the programs need a build step or `nodeargs`.
10. **Bus permissions** (Proposal, `busPermissions` in `src/components/target.ts`): from what Krepis does, a service may configure and read any `*.events` exchange and write any `*.commands` one. Narrower needs the services' subscriptions in the descriptor.
11. **Changing a secret:** a NestJS service loads its secrets once, when it starts, so a new value (Pistis's root account password, to get back in: `../pistis/CLAUDE.md`, Root account) takes effect at its next start: `kubectl rollout restart`, or replacing its containers on Docker (`pulumi up` no longer does, as the environment holds only paths). Reloading while running is not built. An app's secrets still come from External Secrets (hourly), with the same restart.

Raised by step 4:

12. **OPA's configuration unverified:** it relies on OPA substituting `${OPA_CLIENT_SECRET}` from its environment in the configuration file, and on its `oauth2` client credentials authenticating the way Pistis's clients expect (`client_secret_basic`). Both from memory; the first real run will tell. Locally `docker-compose.yml` still fetches the token itself (`opa-token`).
13. **OPA without TLS:** OPA asks for tokens only over https, so a deployment without TLS (no `tlsEmail` / `tlsIssuer`) runs no OPA, and Hephaestus can't deploy. Acceptable for a first trial, or should the platform fetch OPA's token itself over plain http inside the deployment, as `docker-compose.yml` does?
14. **The Collector:** the platform runs no OpenTelemetry Collector (nor Jaeger, Langfuse or Loki): `aether:otlpEndpoint` names one the operator runs, and without it nothing is exported. Deploy a Collector in the platform, and where should its traces and logs go?
15. ~~**Echo:**~~ built as a Proposal (2026-12-29, with its transcriber): a `python-app` kind (The descriptor, Python apps). To confirm: its variables from the hand-written JSON Schema rather than from `config.py` itself, and calls to it left out of the deployment order.
16. **Apps on a read-only root filesystem:** Next.js writes its cache under `.next/cache`; Iris and Atlas don't use `next/image` or incremental regeneration today, so nothing should write there, but the first run should confirm it (or the targets mount a writable directory there).

Raised by LiveKit (2026-12-29):

17. **LiveKit unverified:** configuration through `LIVEKIT_CONFIG` and keys through `LIVEKIT_KEYS` (LiveKit's documented variables, not run here under Pulumi), one UDP port, STUN for the public address, and `hostNetwork` on Kubernetes (one LiveKit per node at most, a firewall open on 7881/tcp and 7882/udp) were written from LiveKit's documentation. No TURN: people behind strict firewalls can't connect (LiveKit's embedded TURN needs a certificate and port 443 or 5349). No Redis, so no egress: rooms aren't recorded in a deployment yet (`ROOM_RECORDINGS_S3_*` unset), and one server only. Add Redis, egress and TURN to the platform, or a managed LiveKit (LiveKit Cloud) as a target's choice?
18. **One `LIVEKIT_URL` for everyone:** Synaxis and Echo reach LiveKit at its public address, as browsers do (signalling only; media is direct). Inside the deployment would save the hop, but Synaxis gives the same address to browsers. A second, internal variable?

Raised by backups (2026-12-29):

19. **Backups unverified:** CloudNativePG's in-tree `barmanObjectStore` (deprecated from 1.26 in favour of the Barman Cloud plugin), rclone's flags, OpenBao's Raft configuration (`cluster_addr` on loopback for one node) and its snapshot's sign-in, `pg_basebackup` over the shared socket (the image's `pg_hba.conf` trusting local replication) and the restore's commands in `RESTORE.md` and `drill.sh` were written from their documentation and tested under mocks only. The first drill will tell; `../docs/backups.md` has the backups' own open questions (Docker's six-hour recovery point, files newer than their copy, alerting).

## Roadmap (Proposal)

1. ~~The package and the CLI skeleton; `faber init` and `faber check` on the descriptors; descriptors for every service.~~ Built for the NestJS services (Iris, Atlas and Echo with step 4), with `faber list` and CI's `faber check`.
2. ~~`faber image`: the Dockerfiles' template (from the hand-written ones), and `faber check` keeping them current.~~ Built for the NestJS services. The template reproduces the hand-written files' instructions exactly (only comments changed, and the order of Hephaestus's packages); Iris, Atlas and Echo with step 4.
3. The components and the targets (`docker` and `kubernetes`, chosen when generating), with mocked unit tests; `faber generate`; `deploy/platform` and one service (Polis). Built, except the deployment itself (open question 6).
4. ~~Every service, Iris and Atlas; migrations, routes, Pistis clients; the shared OPA.~~ Built (with RustFS for Loculus, a Proposal), not deployed; open questions 12 to 16. LiveKit and Echo (2026-12-29, Proposals), open questions 15, 17 and 18.
5. A second target (`aws` or `azure`).
6. Backups (`../docs/backups.md`): steps 1 to 4 built (2026-12-29: Postgres, Loculus's files, OpenBao's snapshots, `RESTORE.md`, `drill.sh`, the erasure ledger's variables and key), not run.

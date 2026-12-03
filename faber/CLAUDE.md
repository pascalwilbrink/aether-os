# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Faber

Faber is Aether-os's **deployment generator**: a command-line tool that writes, for each service, a **Pulumi TypeScript program** that deploys it (its container, database, message-bus access, secrets, configuration, routes and migrations), plus one program for the platform they share. *Faber* is Latin for "maker, craftsman": the smith who makes the tools, beside Hephaestus who does the work.

Package: **`@aether-os/faber`** (a CLI, `faber`, and the Pulumi components the generated programs use), in `faber/`.

Status: **design only.** This file is the starting point. Nothing exists yet: not the package, not `deploy/`, and no Dockerfiles in the repository.

- Statements without a marker are **decided** (with the platform's owner: Faber generates deployments for the existing services; targets are pluggable).
- **(Proposal)** marks a recommendation to confirm, or build in its smallest form.
- **Open questions** are near the end. Don't settle them silently in code.

Read the root `../CLAUDE.md` first, then `../docs/engineering.md` (Configuration and secrets, Health checks, Databases), which the deployments must respect.

## Why

The platform has no way to ship it: no images, no Kubernetes manifests or Helm charts, no infrastructure code, no release workflow. Every service is alike enough (NestJS on Krepis, Postgres with migrations, RabbitMQ through the outbox, Pistis tokens, `/health`, OpenTelemetry, a port) that writing fifteen deployments by hand would mean fifteen copies of the same decisions drifting apart. Faber makes those decisions once, as Pulumi components, and writes each service's program from what the repository already says about it.

## Decisions

| Question | Decision |
|---|---|
| **What Faber makes** | **Deployments of the existing services**, not new services and not generic Pulumi projects. One Pulumi program per service (`deploy/services/<service>/`) and one for the shared platform (`deploy/platform/`). |
| **Generate, don't deploy** | Faber **writes code**; people and CI run Pulumi (`pulumi preview`, `pulumi up`) on it. Faber holds no cloud credentials and keeps no state: Pulumi's stacks do. |
| **Thin programs, logic in components** | A generated program is short: it reads the service's descriptor and calls Faber's components (`AetherService`, `ServiceDatabase`, …). How a service is deployed lives in the components, versioned and tested once; regenerating a program rarely changes more than its descriptor. |
| **Pluggable targets** | The components speak an abstract model (a workload, a database, a bus account, secrets, a route, a migration job). A **target** turns it into real resources. **Kubernetes first** (Pulumi's Kubernetes provider: portable across clouds and local clusters); AWS, Azure and others are later targets behind the same interface. A stack chooses its target in its config. |
| **Committed output** | `deploy/` is committed and reviewed like code. Generated files say so in their header; `faber check` (in CI) fails when they differ from what Faber would write, as `pnpm generate:api` does for the contracts. |
| **The descriptor is the source** | Each service has a **`faber.yaml`** next to its `package.json`: what Faber can't infer, and what a person decided (resources, replicas, which services it calls, its route). `faber init` writes the first one from the repository; people edit it. |
| **Secrets** | Never in the descriptor, the generated code or plain Pulumi config. **OpenBao** is the store (`../docs/engineering.md`); a deployment references paths. Until the services read OpenBao themselves (not built), the target delivers them as the platform's secret objects (Kubernetes Secrets) filled from OpenBao at deploy time, never committed. Pulumi's own encrypted config only for the platform's bootstrap secrets. |
| **Migrations first** | Each release runs the service's migrations (`pnpm migration:run`, the compiled data source) as its own step before the new version takes traffic, never at application start (`../docs/engineering.md`, Databases). |
| **Health** | Liveness on `/health/live`, readiness on `/health` (Krepis's `HealthModule`), for every service and Iris and Atlas. |
| **Images** | One image per service, built from the workspace (Krepis injected, the service's `dist/`, production dependencies only). Faber writes the Dockerfile too (`faber image`), from one template, so images stay alike. Building and pushing is CI's. |

## The descriptor

`<service>/faber.yaml` (Proposal: the shape, kept small):

```yaml
# Written by `faber init polis`, then edited. Validated by `faber check`.
service: polis
kind: nest-service          # nest-service | next-app
port: 3001
image: aether-os/polis      # the registry comes from the stack
replicas: { min: 2, max: 4 }
resources: { cpu: 250m, memory: 512Mi }
database: polis             # its own Postgres database; omit for none
bus: true                   # a RabbitMQ account (exchanges and queues are declared by the service itself)
pistisClient: polis         # its own Pistis client (client credentials), if it has one
calls: [pistis]             # other services it calls: their URLs become *_URL variables
route:                      # omit for internal-only services
  host: api                 # under the stack's domain
  path: /polis
config:                     # non-secret variables the stack can't derive
  OUTBOX_RELAY_INTERVAL_MS: "1000"
secrets:                    # environment variables filled from OpenBao paths
  PISTIS_CLIENT_SECRET: platform/pistis-clients/polis
```

**What `faber init` infers** (Proposal):

- `port` and every variable from the service's **validated environment** (`libs/core/src/config/env.ts`): Faber imports the built schema and reads it with Zod's `toJSONSchema`, so required, optional and defaulted variables are known exactly. Variables with a known meaning are derived, not written: `DATABASE_URL`, `RABBITMQ_URL`, `PISTIS_ISSUER`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `LOG_FORMAT`, `PORT`, and `<SERVICE>_URL` for each service in `calls`.
- `database` from a `migration:run` script; `bus` from the `RABBITMQ_URL` variable; `pistisClient` from `PISTIS_CLIENT_ID`; `kind` from the dependencies (Nest or Next.js).
- Variables whose names look secret (`*_SECRET`, `*_KEY`, `*_TOKEN`, `*_PASSWORD`) are put under `secrets` with a suggested OpenBao path, never a value.

**What `faber check` verifies:** the descriptor's schema; every required variable of the service is derived, in `config` or in `secrets`; every `calls` entry is a service with a descriptor; the generated files and the Dockerfile are current. It runs in CI with the affected-packages filter (`../.github/scripts/affected-filter.sh`).

## The generated programs

```
deploy/
  platform/                 # shared: namespace or account, Postgres, RabbitMQ, OpenBao, OPA,
    Pulumi.yaml             # the OpenTelemetry Collector, ingress, DNS, certificates
    index.ts
  services/
    polis/
      Pulumi.yaml           # project polis; stacks dev, staging, prod
      Pulumi.dev.yaml       # target, registry, domain, sizes (no secrets)
      index.ts              # generated: reads ../../../polis/faber.yaml, one AetherService
      package.json
```

- **Service programs** read the platform's outputs through a Pulumi `StackReference` (`<org>/platform/<stack>`): the Postgres server, the bus, the Collector's endpoint, Pistis's issuer, the domain. Services' URLs for `calls` come from the target (an in-cluster DNS name on Kubernetes).
- **One stack per environment** (`dev`, `staging`, `prod`) per program; the stack's config chooses the target and its settings. A **local** stack against a local cluster (kind, k3d) replaces nothing in `docker-compose.yml`, which stays the way to develop.
- **(Proposal)** a release deploys `platform` first, then the services in dependency order (Pistis and Polis first, from `calls`), each after its migrations.

## Components and targets

**Components** (`@aether-os/faber/components`, Pulumi `ComponentResource`s):

| Component | Makes (abstractly) |
|---|---|
| `AetherService` | The service: its `ServiceDatabase`, `BusAccount`, `ServiceSecrets`, `MigrationJob`, `Workload` and `Route`, from a descriptor and the platform's outputs |
| `ServiceDatabase` | A database and its own role on the platform's Postgres (the database name of `../infra/postgres/init/`), the `DATABASE_URL` as a secret |
| `BusAccount` | A RabbitMQ user limited to the service's own exchange (`<service>.events`, `.commands`) and queues (`<service>.*`) |
| `ServiceSecrets` | The secret variables, from OpenBao paths |
| `MigrationJob` | The image run once with `migration:run`, before the workload rolls out |
| `Workload` | The container: image, replicas, resources, environment, probes, non-root, read-only root filesystem |
| `Route` | Its host and path through the platform's ingress, with TLS |
| `Platform` | The shared stack's pieces (`deploy/platform`) |

**Targets** implement one interface (Proposal, roughly `Target { workload(), database(), busAccount(), secrets(), migrationJob(), route(), serviceUrl() }`):

| Target | Workload | Postgres | RabbitMQ | Secrets | Status |
|---|---|---|---|---|---|
| `kubernetes` | Deployment, Service, HPA, PodDisruptionBudget, NetworkPolicy | an operator in the cluster (CloudNativePG) or an external server | an operator (RabbitMQ Cluster Operator) or an external broker | External Secrets Operator from OpenBao | **First** |
| `aws` | ECS on Fargate | RDS | Amazon MQ (RabbitMQ) | Secrets Manager, synced from OpenBao, or OpenBao directly | Later |
| `azure` | Container Apps | Azure Database for PostgreSQL | a RabbitMQ in Container Apps, or a managed one | Key Vault, synced from OpenBao | Later |

A component never names a provider; a target never knows about a particular service. Adding a target is adding one implementation, with its own tests.

## The CLI

| Command | Does |
|---|---|
| `faber init <service>` | Writes `<service>/faber.yaml` from the repository (above). Refuses to overwrite one. |
| `faber generate [<service>…] [--all]` | Writes `deploy/services/<service>/` (and `deploy/platform/` with `--all`), formatted with Prettier. |
| `faber image [<service>…]` | Writes the service's `Dockerfile` (and `.dockerignore`) from the template. |
| `faber check [<service>…]` | Validates descriptors against the services, and fails when generated files are out of date. CI runs it. |
| `faber diff [<service>…]` | What `generate` would change, without writing. |
| `faber list` | The services with a descriptor, their kind, port, database and calls. |

It reads the workspace from `pnpm-workspace.yaml`. It never calls a cloud, never runs Pulumi, and never reads a secret.

## How it fits

- **Services:** each keeps its `faber.yaml`; nothing in a service's code depends on Faber.
- **Krepis:** its conventions (health endpoints, telemetry variables, the outbox's exchanges, the log format) are what the components rely on. A Krepis change to one of them is a Faber change too.
- **Pistis:** production clients come from `PISTIS_CLIENTS` (each service's client and secret); Faber's platform program writes it from the descriptors' `pistisClient`s, with secrets from OpenBao.
- **OpenBao:** the platform program deploys it (or uses an external one) and sets up each service's access (a policy per service, Kubernetes auth). Services reading OpenBao themselves is `../docs/engineering.md`'s target and not built; until then the secret objects bridge it.
- **Observability:** every workload gets `OTEL_EXPORTER_OTLP_ENDPOINT` (the platform's Collector) and `LOG_FORMAT=json`.
- **Hephaestus** is the exception: its sandboxes need a container runtime it can drive (Docker locally, a microVM provider in production). Its descriptor names the sandbox provider; the Kubernetes target won't give it the Docker socket.
- **Iris and Atlas** are `next-app`s: no database or bus, a public route, their Pistis clients' redirect URIs from their route.

## Rules

- Generated programs contain no logic that isn't in a component: fix the component, then regenerate.
- No secret values anywhere Faber writes. A secret is a name and an OpenBao path.
- Deterministic output: the same descriptors give byte-identical files (sorted keys, no timestamps), so `faber check` works.
- Components are unit-tested with Pulumi's mocks (`pulumi.runtime.setMocks`): what each target makes for a descriptor. The CLI is tested on fixtures (a small fake workspace) with snapshots of what it writes.
- The CLI is TypeScript (ESM, like the services), in the workspace, with `bin: faber`.

## Open questions

1. **Kubernetes packaging.** Plain Pulumi resources (proposed), or generate Helm charts that Pulumi installs, for teams that want charts?
2. **Databases in production.** Operators in the cluster, or managed Postgres per cloud from day one? The target interface allows both; which is the default for `kubernetes`?
3. **Where stacks keep state.** Pulumi Cloud, or a self-managed backend (S3-compatible storage, which RustFS provides locally)?
4. **Releases.** Does a release workflow (build images, push, `pulumi up` per stack) belong in `.github/workflows/` next to CI, and who approves production?
5. **Per-organization isolation.** One shared deployment for every organization (proposed, as the services are multi-tenant), or dedicated deployments for some customers (a stack per customer)?
6. **Themis and OPA bundles.** When Themis exists, does the platform program run OPA as a sidecar per service (as `../CLAUDE.md` describes for Hephaestus) or one shared OPA?

## Roadmap (Proposal)

1. The package and the CLI skeleton; `faber init` and `faber check` on the descriptors; descriptors for every service.
2. `faber image`: one Dockerfile template, images built in CI.
3. The components and the `kubernetes` target, with mocked unit tests; `faber generate`; `deploy/platform` and one service (Polis) deployed to a local cluster.
4. Every service, Iris and Atlas; migrations, routes, Pistis clients; a release workflow.
5. A second target (`aws` or `azure`).

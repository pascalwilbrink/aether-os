# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Archeion

Archeion is Aether-os's catalog of an organization's **templates and starter kits**, and the engine that turns them, with parameters, into **provisioning plans**: the resources to create in the services that own them, in order, and the files to write. It never creates those resources itself: Initium applies plans with the person's own token. The _archeion_ was a Greek city's record office.

Package: **`@aether-os/archeion`**, port **`3020`**, database `archeion`, exchange `archeion.events`.

Status: **step 1 built** (`../docs/archeion.md`, Build order): the catalog of templates and starter kits, their versions and packages, kept in Loculus, and their events. Rendering, composition, scaffolds and plans are designed, not built. Read the design, the root `../CLAUDE.md`, `../docs/api.md` and `../docs/engineering.md` before writing code here.

It follows `../docs/engineering.md` like Kriterion, which it was started from: NestJS 12 (ESM, TypeScript 6), controller → service → TypeORM repository with a mapper, Zod DTOs generated from the spec (`../contracts/archeion.openapi.yaml`), `typeorm-transactional`, Postgres with migrations, tests against Postgres and RabbitMQ in containers.

## Commands

```bash
pnpm install                   # from the workspace root (../)
pnpm env:sync                  # at the root (../), once `cp .env.example .env` there; then `docker compose up -d` in ../
pnpm start:dev                 # build, run migrations, then watch mode on $PORT (default 3020)
pnpm build
pnpm lint
pnpm format
pnpm generate:api              # libs/core/src/api/generated (Archeion's spec), clients/polis and clients/loculus, events/generated (archeion.asyncapi.yaml)

pnpm migration:run             # on dist/: build first
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it, give it an empty down() and add it to migrations/index.ts

pnpm test                      # unit tests: checking packages, zips, dependencies, version transitions
pnpm test:e2e                  # test/*.e2e-spec.ts against Postgres and RabbitMQ; needs Docker
```

## Configuration

Validated at startup (`libs/core/src/config/env.ts`, `archeionConfigModule()`); locally from `.env`: `DATABASE_URL`, `RABBITMQ_URL`, `OUTBOX_RELAY_INTERVAL_MS` (1000), `PORT` (3020), `PISTIS_ISSUER` (and `PISTIS_JWKS` in tests), `PISTIS_CLIENT_ID` (`archeion`) and `PISTIS_CLIENT_SECRET` (Archeion's own client at Pistis, client credentials with `platform:read` for Polis and `files:manage` for Loculus; outside production Pistis registers `archeion` / `archeion-dev-secret`), `POLIS_URL`, `LOCULUS_URL` (without it, creating or replacing a version and downloading a package are `503`), `RATE_LIMIT_DEFAULT` (1,200 a minute per caller), `RATE_LIMITS`, `TRUST_PROXY`. Request bodies may be 16 MB (`configureArcheionApp`): a package is sent as JSON, up to 10 MiB of files, base64 for binary ones.

## Architecture

`src/` is the app shell; the code lives in `libs/`, aliased `@archeion/<name>`. Dependency graph: `core` ← `tenancy`, `packages` ← `catalog`.

- **`core`:** configuration, the database, Krepis re-exported, Archeion's API types and Zod schemas, the generated Polis and Loculus clients, its events (`ArcheionEvents`, `ARCHEION_PUBLISHED_EVENTS`) and rate limits (`RATE_LIMITS.packages`: 60 a minute per caller and 300 per organization on writing and checking packages).
- **`tenancy`:** `TenancyService.assertOrganizationAcceptsWrites` (Polis's organization through `HttpPolisClient`, Archeion's own token: 404, `ORGANIZATION_SUSPENDED`, `503` when Polis doesn't answer).
- **`packages`** (pure but the store; unit-tested in `check-package.spec.ts`):
  - `checkPackage(files)`: every problem at once, as `{ path, message }`: the files (`decodeFiles`: at most 500 and 10 MiB, paths of at most 255 characters without `..`, absolute paths, backslashes or duplicates, valid base64), the manifest (`archeion.yaml`, at most 64 KiB, YAML with unique keys, `apiVersion`, `kind`, the generated Zod schema of its kind, and keys the schema dropped reported as unknown, `with` left free), the parameter schema (at most 64 KiB, JSON, `"type": "object"`, no `writeOnly` anywhere, compiled by Ajv's 2020-12 in strict mode), each file's role (`manifest`, `schema`, `template`, `partial`, `asset`, `document`; a file in no directory of the manifest is a problem, a starter kit holds only its manifest, schema and documents, hidden files only among templates and assets, partials `.hbs`, the directories apart and not empty), `requires.archeion` against the package format (`FORMAT_VERSION`, 1.0.0), a template's exactly one of `files` and `resource` (only `RESOURCE_TYPES`: Polis's departments, teams and projects, Agora's agents), and a kit's dependencies (refs `template:<name>@<range>` / `starter-kit:<name>@<range>`, keys unique, not itself, `inherit` naming the kit's own parameters and never also in `with`). `packageArchive`: one deterministic zip (sorted paths, a fixed time, `fflate`) and its SHA-256.
  - `PackageStore` (abstract; `PackagesModule`): `LoculusPackageStore` with `LOCULUS_URL` (an organization file of Loculus's with Archeion's own token, `files:manage`: declared, `PUT` to the signed URL with its headers, completed; downloads signed; a refused token renewed once; Loculus or the storage not answering is `503`), else `UnconfiguredPackageStore` (`503`).
- **`catalog`:** templates and starter kits in the same tables, `kind` apart (`catalog_items`, `catalog_versions`, migration `Catalog`).
  - `CatalogService`: create (`CATALOG_NAME_TAKEN` per organization and kind), list (newest first, keyset cursors bound to the filters: `status` active / archived / all, `name`, `category`, `tag`, `q` over name, display name and description, and a template's `type`), read, change the display fields (`PUT`, `If-Match` on `version`), archive (final, idempotent; changes refused afterwards, `CATALOG_ARCHIVED`). `lockForChange` locks the item's row, so changes to one item and its versions take turns; every change bumps its `version`, its events' `aggregateVersion`.
  - `CatalogVersionsService`: a version is created from a package (`PACKAGE_INVALID` with every problem, and the package must be the item's: its kind, name and a template's type), checked, zipped and **stored in Loculus before its transaction**; a transaction that fails deletes the file again. One draft at a time (`CATALOG_DRAFT_EXISTS`, and a partial unique index), a semantic version once per item (`CATALOG_VERSION_TAKEN`); a draft's package is replaced in place (`PUT`, `If-Match` on `revision`; the old file removed after the commit). `version-transitions.ts`: publish (draft → published) and deprecate (published → deprecated), repeating one a no-op, anything else `CATALOG_VERSION_INVALID_TRANSITION`; a published version never changes (`CATALOG_VERSION_NOT_DRAFT`), and any number of them coexist. The item's latest is its highest published version by semver (`refreshLatest`), whose manifest gives the item its display name, description, category and tags (`template.updated`). Publishing a starter kit resolves each dependency to the highest published version of an active item satisfying its range (`DEPENDENCY_UNRESOLVED`) and follows the kits it reaches looking for itself (`DEPENDENCY_CYCLE`, `dependencies.ts`, at most 20 deep), both with every problem. `download` gives the package's signed URL.
  - Controllers: `/v1/organizations/{organizationId}/templates` and `/starter-kits` (the same routes each: the item, `…/archive`, `…/versions`, `…/versions/{versionId}`, `…/publish`, `…/deprecate`, `…/package`) and `POST …/validations` (a package checked, nothing kept). `org:template:read` to read (every role, and platform services with `platform:read`), `org:template:write` to change (owners, admins, members), `org:template:publish` to publish and deprecate (owners and admins).
- **Events** (`../contracts/archeion.asyncapi.yaml`, on `archeion.events`): `template.created`, `.updated`, `.archived`, `template-version.created`, `.updated`, `.published`, `.deprecated`, and the same for `starter-kit`; IDs, names, versions and checksums, never a package's content.
- **Access changes:** Polis's `membership.*` events through the inbox (`AccessChangesModule`).
- **Health:** `/health` checks the database, RabbitMQ, Pistis, Polis and, when set, Loculus (`../docs/engineering.md`, Health checks).

## Tests

`test/global-setup.ts` starts Postgres and RabbitMQ, applies the migrations and fails if the entities differ from them; `test/app.ts` builds the app with `test/fake-polis.ts` and `test/fake-package-store.ts` (Loculus as a map; `down` refuses). Packages come from `libs/packages/src/testing/packages.ts` (a files template, a resource template, a starter kit). `test/catalog.e2e-spec.ts`: versions created, replaced, published and deprecated, the latest version, starter kits' dependencies and cycles, filters and cursors, archiving, permissions and tenancy, downloads and validation; `test/rate-limits.e2e-spec.ts`, `test/health.e2e-spec.ts`.

## Decisions (summary; the reasons are in `../docs/archeion.md`)

- **Two concepts:** templates (one resource, rendered as the owning service's own create request, or a set of files) and starter kits (templates and kits composed, parameters passed down by `inherit` and `with`). No blueprints yet.
- **The organization's catalog** only: everything under `/v1/organizations/{organizationId}`, by UUID; semver is a field.
- **Plans, not provisioning:** Archeion composes, renders and checks; **Initium** applies a plan's resources, step by step, with the person's token, and **Hephaestus** writes files: a task's **scaffold** (a pinned file template version and parameters) is rendered, unpacked into its sandbox and committed before the agent runs. Archeion never calls Agora, Polis, Kairos or the others to create anything.
- **What it's for:** a new project from a starter kit (resources and base code), a task that starts from scaffolded files (a Laravel feature's controller, service and repository), a deliverable from a kit (a Slidev presentation with the kit's theme).
- **Resources checked against their owners' contracts:** each resource template's rendered request is checked with the owner's Zod schema from `@aether-os/contracts`.
- **Handlebars, locked down:** `strict`, `knownHelpersOnly`, Archeion's own helpers only, the package's partials only, no prototype access, rendering in a worker thread with time and memory limits; packages are untrusted input.
- **Deterministic:** the same packages, parameters and resolution give the same plan (`inputsSha256`).
- **Storage:** manifests and metadata in Postgres; package contents as one zip per version in Loculus (organization files, Archeion's own token with `files:manage`); a plan's files in its project, written with the caller's token.
- **Layout:** controller → service → TypeORM repository with mappers, like every service; libraries `catalog` and `packages` built, `rendering`, `composition` and `plans` to come.
- **Permissions:** `org:template:read`, `org:template:write`, `org:template:publish` (Krepis's table).

## Build order

1. Contract and catalog (templates, starter kits, versions, packages in Loculus, events). **Built.**
2. Rendering and composition, the examples (`examples/`) and the seed.
3. Scaffolds on tasks in Hephaestus and Iris, with the end-to-end check.
4. Provisioning plans, Initium applying them, Atlas's **New project from a kit**.
5. More resource types; Initium's onboarding offering starter kits; repositories created by Proxenos.

## Open questions

See `../docs/archeion.md`, Open questions: a shared catalog, unattended plans from Kairos, updating what a plan made, pushing files to a new repository, blueprints.

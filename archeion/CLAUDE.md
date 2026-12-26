# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Archeion

Archeion is Aether-os's catalog of an organization's **templates and starter kits**, and the engine that turns them, with parameters, into **provisioning plans**: the resources to create in the services that own them, in order, and the files to write. It never creates those resources itself: Initium applies plans with the person's own token. The _archeion_ was a Greek city's record office.

Package: **`@aether-os/archeion`**, port **`3020`**, database `archeion`, exchange `archeion.events`.

Status: **steps 1 to 3 built** (`../docs/archeion.md`, Build order): the catalog of templates and starter kits, their versions and packages, kept in Loculus, and their events; rendering (locked-down Handlebars in a worker thread) and composition (`POST …/compositions`, `POST …/renders`), the examples and the seed; renders kept as a zip of a project's files for Hephaestus's **scaffolds on tasks**. Plans are designed, not built. Read the design, the root `../CLAUDE.md`, `../docs/api.md` and `../docs/engineering.md` before writing code here.

It follows `../docs/engineering.md` like Kriterion, which it was started from: NestJS 12 (ESM, TypeScript 6), controller → service → TypeORM repository with a mapper, Zod DTOs generated from the spec (`../contracts/archeion.openapi.yaml`), `typeorm-transactional`, Postgres with migrations, tests against Postgres and RabbitMQ in containers.

## Commands

```bash
pnpm install                   # from the workspace root (../)
pnpm env:sync                  # at the root (../), once `cp .env.example .env` there; then `docker compose up -d` in ../
pnpm start:dev                 # build, run migrations, then watch mode on $PORT (default 3020)
pnpm build
pnpm lint
pnpm format
pnpm generate:api              # libs/core/src/api/generated (Archeion's spec), clients/polis (with its Zod schemas), clients/loculus, clients/agora (Zod schemas only), events/generated (archeion.asyncapi.yaml)
pnpm seed                      # the examples (examples/) into an organization: ARCHEION_TOKEN (an owner's or admin's) and ORGANIZATION_ID; --draft to leave them unpublished

pnpm migration:run             # on dist/: build first
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it, give it an empty down() and add it to migrations/index.ts

pnpm test                      # unit tests: checking packages, zips, dependencies, version transitions, the renderer, composing, the examples
pnpm test:e2e                  # test/*.e2e-spec.ts against Postgres and RabbitMQ; needs Docker
```

## Configuration

Validated at startup (`libs/core/src/config/env.ts`, `archeionConfigModule()`); locally from `.env`: `DATABASE_URL`, `RABBITMQ_URL`, `OUTBOX_RELAY_INTERVAL_MS` (1000), `PORT` (3020), `PISTIS_ISSUER` (and `PISTIS_JWKS` in tests), `PISTIS_CLIENT_ID` (`archeion`) and `PISTIS_CLIENT_SECRET` (Archeion's own client at Pistis, client credentials with `platform:read` for Polis and `files:manage` for Loculus; outside production Pistis registers `archeion` / `archeion-dev-secret`), `POLIS_URL`, `LOCULUS_URL` (without it, creating or replacing a version, downloading a package, composing and rendering are `503`), `RATE_LIMIT_DEFAULT` (1,200 a minute per caller), `RATE_LIMITS`, `TRUST_PROXY`. Request bodies may be 16 MB (`configureArcheionApp`): a package is sent as JSON, up to 10 MiB of files, base64 for binary ones.

## Architecture

`src/` is the app shell; the code lives in `libs/`, aliased `@archeion/<name>`. Dependency graph: `core` ← `tenancy`, `packages` ← `rendering` ← `composition` ← `catalog`.

- **`core`:** configuration, the database, Krepis re-exported, Archeion's API types and Zod schemas, the generated Polis and Loculus clients, the owners' create requests as their own Zod schemas (`OWNER_REQUESTS`: Polis's department, team and project, Agora's agent, generated from their specs), its events (`ArcheionEvents`, `ARCHEION_PUBLISHED_EVENTS`) and rate limits (`RATE_LIMITS.packages`: 60 a minute per caller and 300 per organization on writing and checking packages; `RATE_LIMITS.renders`, the same on composing and rendering).
- **`tenancy`:** `TenancyService.assertOrganizationAcceptsWrites` (Polis's organization through `HttpPolisClient`, Archeion's own token: 404, `ORGANIZATION_SUSPENDED`, `503` when Polis doesn't answer).
- **`packages`** (pure but the store; unit-tested in `check-package.spec.ts`):
  - `checkPackage(files)`: every problem at once, as `{ path, message }`: the files (`decodeFiles`: at most 500 and 10 MiB, paths of at most 255 characters without `..`, absolute paths, backslashes or duplicates, valid base64), the manifest (`archeion.yaml`, at most 64 KiB, YAML with unique keys, `apiVersion`, `kind`, the generated Zod schema of its kind, and keys the schema dropped reported as unknown, `with` left free), the parameter schema (at most 64 KiB, JSON, `"type": "object"`, no `writeOnly` anywhere, compiled by Ajv's 2020-12 in strict mode), each file's role (`manifest`, `schema`, `template`, `partial`, `asset`, `document`; a file in no directory of the manifest is a problem, a starter kit without files of its own holds only its manifest, schema and documents, hidden files only among templates and assets, partials `.hbs`, the directories apart and not empty), `requires.archeion` against the package format (`FORMAT_VERSION`, 1.0.0), a template's exactly one of `files` and `resource` (only `RESOURCE_TYPES`: Polis's departments, teams and projects, Agora's agents), a kit's dependencies (refs `template:<name>@<range>` / `starter-kit:<name>@<range>`, keys unique, not itself, `inherit` naming the kit's own parameters and never also in `with`, `when` a pointer to a boolean in its schema) and files of its own (`spec.files`, as a template's; a kit has dependencies, files or both), files rendered at most 1 MiB, and `spec.files.entries` (`pointers.ts`: `each` a pointer to a list, `context` to any part, `when` to a boolean, through `properties`, `items` and local `$ref`s; `schema` only a `$ref` into the package's schema, the one at the entry's pointer). `packageArchive`: one deterministic zip (sorted paths, a fixed time, `fflate`) and its SHA-256.
  - `PackageStore` (abstract; `PackagesModule`): `LoculusPackageStore` with `LOCULUS_URL` (an organization file of Loculus's with Archeion's own token, `files:manage`: declared, `PUT` to the signed URL with its headers, completed; downloads signed, `get` reads the bytes through one; a refused token renewed once; Loculus or the storage not answering is `503`), else `UnconfiguredPackageStore` (`503`). `putInProject` keeps a render's zip as a file of a project with the **caller's own token** (no renewal or retry; Loculus's `401`/`403` → `403`, `404` → `404`, a `409` with its code passed on).
- **`rendering`** (unit-tested in `renderer.spec.ts`):
  - `Renderer`: templates rendered in a worker thread of its own per composition (`render-worker.ts`, self-contained so it runs from source in tests): Handlebars `strict`, `knownHelpersOnly`, `noEscape`, prototype access off, Archeion's helpers only (`eq`, `ne`, `and`, `or`, `not`, `default`, `json`, `yaml`, `kebab`, `camel`, `pascal`, `snake`, `upper`, `lower`, `indent`, `join`, `ref`; no `log`), the package's partials only, never a computed partial name, no decorator but `inline`, the context the parameters and nothing else (no environment). A template taking over 5 s, or the worker over 64 MiB of heap, terminates it (`RenderAborted`, naming the template). Each item's error comes back on its own.
  - `renderFiles`: every file under `source` (`.hbs` rendered without the suffix, others copied), its path a template too, `entries` (`each` once per item with `@index` and `@root`, `context`, `when` read from the root), `assets` copied, each file's conflict mode (`rules` by glob, `globs.ts`). `renderResource`: the request's YAML rendered and read, checked against `OWNER_REQUESTS` with step references (`$ref:steps.<key>.<field>`) standing in for IDs; the key is the node's key path, or the rendered `resource.key` alone.
- **`composition`** (pure but the catalog it's given; unit-tested in `compose.spec.ts` and `examples.spec.ts`): `compose(catalog, renderer, root, parameters)`: rounds over the tree until the versions settle, each template or kit at the highest published version fitting every range asking for it (a deprecated one only when named exactly, a draft only as the root; `DEPENDENCY_UNRESOLVED`, `VERSION_CONFLICT`), cycles (`DEPENDENCY_CYCLE`), at most 8 levels and 200 nodes; parameters merged (`inherit`, then `with` rendered over the kit's parameters, a lone `{{name}}` keeping its type) and checked with each package's schema, defaults filled in (`parameters.ts`, Ajv compiled once per checksum; `PARAMETERS_INVALID` as `app.lead:/model`), a dependency left out unless its `when` is true; then every node rendered, its files under its `path`, files written twice and duplicate step keys refused (`RESOURCE_CONFLICT`), 20 MiB at most (`RENDER_TOO_LARGE`), steps ordered after the steps they reference (a reference to a step it doesn't make is `RENDER_FAILED`); `inputsSha256` (packages by checksum and the parameters, keys sorted) and `outputSha256`. Refusals are `CompositionError` with one code and every problem under it.
- **`catalog`:** templates and starter kits in the same tables, `kind` apart (`catalog_items`, `catalog_versions`, migration `Catalog`).
  - `CatalogService`: create (`CATALOG_NAME_TAKEN` per organization and kind), list (newest first, keyset cursors bound to the filters: `status` active / archived / all, `name`, `category`, `tag`, `q` over name, display name and description, and a template's `type`), read, change the display fields (`PUT`, `If-Match` on `version`), archive (final, idempotent; changes refused afterwards, `CATALOG_ARCHIVED`). `lockForChange` locks the item's row, so changes to one item and its versions take turns; every change bumps its `version`, its events' `aggregateVersion`.
  - `CatalogVersionsService`: a version is created from a package (`PACKAGE_INVALID` with every problem, and the package must be the item's: its kind, name and a template's type), checked, zipped and **stored in Loculus before its transaction**; a transaction that fails deletes the file again. One draft at a time (`CATALOG_DRAFT_EXISTS`, and a partial unique index), a semantic version once per item (`CATALOG_VERSION_TAKEN`); a draft's package is replaced in place (`PUT`, `If-Match` on `revision`; the old file removed after the commit). `version-transitions.ts`: publish (draft → published) and deprecate (published → deprecated), repeating one a no-op, anything else `CATALOG_VERSION_INVALID_TRANSITION`; a published version never changes (`CATALOG_VERSION_NOT_DRAFT`), and any number of them coexist. The item's latest is its highest published version by semver (`refreshLatest`), whose manifest gives the item its display name, description, category and tags (`template.updated`). Publishing a starter kit resolves each dependency to the highest published version of an active item satisfying its range (`DEPENDENCY_UNRESOLVED`) and follows the kits it reaches looking for itself (`DEPENDENCY_CYCLE`, `dependencies.ts`, at most 20 deep), both with every problem. `download` gives the package's signed URL.
  - `CompositionsService`: the root by version ID (any status, the organization's) or by ref (the highest published version), the catalog offered to `compose` (active items' published and deprecated versions; packages read from Loculus, their checksum checked, read again and kept by checksum, 50 at most), the result shaped for the API (text `utf8`, anything else `base64`; contents only for renders, at most 5 MiB, `RENDER_TOO_LARGE`). A render with `?as=zip` (and `projectId` in the body, both or neither, else `400`) instead zips the files (`zipPackage`, deterministic), keeps the zip in the project through `putInProject` with the caller's token from the `Authorization` header, and answers with `archive` (file ID, `<name>-<version>.zip`, size, SHA-256) and the files without contents; a composition with resources is `409 RENDER_FAILED`. This is how Hephaestus renders a task's scaffold, with the task's token.
  - Controllers: `/v1/organizations/{organizationId}/templates` and `/starter-kits` (the same routes each: the item, `…/archive`, `…/versions`, `…/versions/{versionId}`, `…/publish`, `…/deprecate`, `…/package`), `POST …/validations` (a package checked, nothing kept), `POST …/compositions` and `POST …/renders` (nothing kept). `org:template:read` to read (every role, and platform services with `platform:read`; compositions too, which Hephaestus asks with its own token to pin a task's scaffold, but not renders), `org:template:write` to change (owners, admins, members), `org:template:publish` to publish and deprecate (owners and admins).
- **Events** (`../contracts/archeion.asyncapi.yaml`, on `archeion.events`): `template.created`, `.updated`, `.archived`, `template-version.created`, `.updated`, `.published`, `.deprecated`, and the same for `starter-kit`; IDs, names, versions and checksums, never a package's content.
- **Access changes:** Polis's `membership.*` events through the inbox (`AccessChangesModule`).
- **Health:** `/health` checks the database, RabbitMQ, Pistis, Polis and, when set, Loculus (`../docs/engineering.md`, Health checks).

## Tests

`test/global-setup.ts` starts Postgres and RabbitMQ, applies the migrations and fails if the entities differ from them; `test/app.ts` builds the app with `test/fake-polis.ts` and `test/fake-package-store.ts` (Loculus as a map; `down` refuses). Packages come from `libs/packages/src/testing/packages.ts` (a files template, a resource template, a starter kit, a template with entries, a kit with files). `test/catalog.e2e-spec.ts`: versions created, replaced, published and deprecated, the latest version, starter kits' dependencies and cycles, filters and cursors, archiving, permissions and tenancy, downloads and validation; `test/compositions.e2e-spec.ts`: composing a draft kit (versions, merged parameters, resources, files), renders with contents and by ref, zip renders into a project's files (the caller's token, refusals) and platform tokens composing but not rendering, refusals, tenancy, Loculus down, and `pnpm seed` run against the app; `test/rate-limits.e2e-spec.ts`, `test/health.e2e-spec.ts`.

## Decisions (summary; the reasons are in `../docs/archeion.md`)

- **Two concepts:** templates (one resource, rendered as the owning service's own create request, or a set of files) and starter kits (templates and kits composed, parameters passed down by `inherit` and `with`). No blueprints yet.
- **The organization's catalog** only: everything under `/v1/organizations/{organizationId}`, by UUID; semver is a field.
- **Plans, not provisioning:** Archeion composes, renders and checks; **Initium** applies a plan's resources, step by step, with the person's token, and **Hephaestus** writes files: a task's **scaffold** (a pinned version of a file template or a kit with files, and its parameters) is rendered as a zip in the task's project, unpacked into its sandbox and committed before the agent runs (`../hephaestus/CLAUDE.md`, Scaffolds). Archeion never calls Agora, Polis, Kairos or the others to create anything.
- **What it's for:** a new project from a starter kit (resources and base code), a task that starts from scaffolded files (a Laravel feature's controller, service and repository), a deliverable from a kit (a Slidev presentation with the kit's theme).
- **Resources checked against their owners' contracts:** each resource template's rendered request is checked with the owner's Zod schema from `@aether-os/contracts`.
- **Handlebars, locked down:** `strict`, `knownHelpersOnly`, Archeion's own helpers only, the package's partials only, no prototype access, rendering in a worker thread with time and memory limits; packages are untrusted input.
- **Deterministic:** the same packages, parameters and resolution give the same plan (`inputsSha256`).
- **Storage:** manifests and metadata in Postgres; package contents as one zip per version in Loculus (organization files, Archeion's own token with `files:manage`); a plan's files in its project, written with the caller's token.
- **One schema per package:** files point into it (`each`, `context`, `when`); a dependency's `when` too.
- **Layout:** controller → service → TypeORM repository with mappers, like every service; libraries `catalog`, `packages`, `rendering` and `composition` built, `plans` to come.
- **Permissions:** `org:template:read`, `org:template:write`, `org:template:publish` (Krepis's table).

## Build order

1. Contract and catalog (templates, starter kits, versions, packages in Loculus, events). **Built.**
2. Rendering and composition, the examples (`examples/`) and the seed. **Built** (renders kept as a zip in Loculus come with step 3).
3. Scaffolds on tasks in Hephaestus and Iris (renders kept as a project's zip in Loculus). **Built**; the whole-flow check in `e2e/` still to come.
4. Provisioning plans, Initium applying them, Atlas's **New project from a kit**.
5. More resource types; Initium's onboarding offering starter kits; repositories created by Proxenos.

## Open questions

See `../docs/archeion.md`, Open questions: a shared catalog, unattended plans from Kairos, updating what a plan made, pushing files to a new repository, blueprints.

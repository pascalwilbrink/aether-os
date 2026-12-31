# Aether-os contracts

API contracts shared between Aether-os components, published in the workspace as the `@aether-os/contracts` package. These specs are the source of truth: change the spec first, then regenerate types in each consumer.

Every spec follows `../docs/api.md`: only `GET`, `POST`, `PUT` and `DELETE` (never `PATCH`), paths under `/v1`, IDs as `type: string, format: uuid`, errors as the shared `Problem` schema (RFC 9457), and lists with `limit` / `cursor` → `items` / `nextCursor`.

Shared definitions (the `Problem` schema, the `Limit` and `Cursor` parameters, `NextCursor`, the `BadRequest` and `NotFound` responses) live in `common.openapi.yaml`; service specs reference them with `$ref: './common.openapi.yaml#/components/...'`, and the generator bundles them into each consumer's types.

| Spec                         | Served by                                                                                                                   | Consumed by                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `polis.openapi.yaml`         | Polis                                                                                                                       | Hephaestus, Pistis, Kairos, Kerykes, Agora, Seshat and Pylon (generated HTTP clients); later Iris                           |
| `hephaestus.openapi.yaml`    | Hephaestus                                                                                                                  | Iris; Agora (`checkAgentVersion`, generated HTTP client)                                                                    |
| `agora.openapi.yaml`         | Agora (agents and their versions)                                                                                           | Iris                                                                                                                        |
| `agora.asyncapi.yaml`        | Agora (agent and version events on `agora.events`)                                                                          | Hephaestus (its copy of agents and published versions), Pylon (its copy of agents); later Kairos, Kriterion                 |
| `pistis.openapi.yaml`        | Pistis                                                                                                                      | Iris; Kerykes (users' email addresses, generated HTTP client)                                                               |
| `proxenos.openapi.yaml`      | Proxenos (the GitHub App, repository links, tokens, webhooks)                                                               | later Hephaestus (repository tokens) and Iris                                                                               |
| `proxenos.asyncapi.yaml`     | Proxenos (events on `proxenos.events`)                                                                                      | Hephaestus (pull requests), Kairos (issues)                                                                                 |
| `kairos.openapi.yaml`        | Kairos (automations and their runs)                                                                                         | later Iris                                                                                                                  |
| `kairos.asyncapi.yaml`       | Kairos (events on `kairos.events`)                                                                                          | later Iris, Kriterion                                                                                                       |
| `kerykes.openapi.yaml`       | Kerykes (each user's inbox)                                                                                                 | Iris                                                                                                                        |
| `loculus.openapi.yaml`       | Loculus (each project's files)                                                                                              | Hephaestus, Iris, Seshat (documents' files, generated HTTP client)                                                          |
| `seshat.openapi.yaml`        | Seshat (each project's knowledge)                                                                                           | later Hephaestus (agents' knowledge tools) and Iris                                                                         |
| `pylon.openapi.yaml`         | Pylon (the model gateway: provider pass-through, embeddings, catalogue, keys, budgets, usage)                               | Hephaestus (budget checks, task trees' budgets, usage) and Agora (`listModels`), generated HTTP clients; Iris; later Seshat |
| `pylon.asyncapi.yaml`        | Pylon (budget events on `pylon.events`)                                                                                     | Kerykes (`budget.threshold-reached`); later Hephaestus, Iris                                                                |
| `ergon.openapi.yaml`         | Ergon (work items, their lifecycle and activity, assignments, dependencies)                                                 | later Iris, Kairos and agents' tools                                                                                        |
| `ergon.asyncapi.yaml`        | Ergon (`work-item.*`, `work-assignment.changed`, `work-dependency.*` on `ergon.events`)                                     | later Kairos (starting agents on assigned work), Kerykes, Iris                                                              |
| `episteme.openapi.yaml`      | Episteme (knowledge governance: resources, versions, reviews and publication, scopes, stewards, audit)                      | later Iris, Atlas, Seshat (content to index) and agents' tools                                                              |
| `episteme.asyncapi.yaml`     | Episteme (`knowledge-resource.*`, `knowledge-version.*` on `episteme.events`)                                               | later Seshat (indexing), Kerykes, Iris, Atlas                                                                               |
| `initium.openapi.yaml`       | Initium (onboarding: a signed-in person creates an organization and sets it up step by step)                                | later Iris                                                                                                                  |
| `initium.asyncapi.yaml`      | Initium (`onboarding.*` on `initium.events`)                                                                                | none yet                                                                                                                    |
| `themis.openapi.yaml`        | Themis (policy sets, their versions and checks, the platform's OPA bundle)                                                  | OPA (the bundle); later Iris                                                                                                |
| `themis.asyncapi.yaml`       | Themis (`policy-set.*`, `policy-set-version.*` on `themis.events`)                                                          | (none yet)                                                                                                                  |
| `archeion.openapi.yaml`      | Archeion (templates, starter kits, their versions and packages; validating a package)                                       | (none yet; later Hephaestus, Initium, Atlas and Iris)                                                                       |
| `archeion.asyncapi.yaml`     | Archeion (`template.*`, `template-version.*`, `starter-kit.*`, `starter-kit-version.*` on `archeion.events`)                | Mnemon (the audit log)                                                                                                      |
| `kriterion.openapi.yaml`     | Kriterion (evaluators, their versions, judgements of `judge` criteria)                                                      | Hephaestus (pins and judge checks); later Iris                                                                              |
| `kriterion.asyncapi.yaml`    | Kriterion (`evaluator.*`, `evaluator-version.*`, `judgement.recorded` on `kriterion.events`)                                | (none yet)                                                                                                                  |
| `tenant-purge.asyncapi.yaml` | Every service but Polis (`tenant-purge.completed` on its own exchange, Krepis's `TenantPurgeModule`, `../docs/deletion.md`) | Polis (purges its own rows once every service has)                                                                          |
| `tenant-export.asyncapi.yaml` | Every service (`tenant-export.completed` and `.failed` on its own exchange, Krepis's `TenantExportModule`, `../docs/export.md`) | Polis (puts the organization's export together once every part is in) |
| `mnemon.openapi.yaml`        | Mnemon (the audit log: entries read by owners and admins; no writes)                                                        | Atlas (the Audit log page)                                                                                                  |
| `synaxis.openapi.yaml`       | Synaxis (meetings: participants, channels, transitions, their stream; the organization's meeting settings)                  | Iris (the Meetings pages)                                                                                                   |
| `synaxis.asyncapi.yaml`      | Synaxis (`meeting.*`, `meeting-settings.changed` on `synaxis.events`)                                                       | Mnemon (the audit log)                                                                                                      |
| `seshat.asyncapi.yaml`       | Seshat (knowledge item events on `seshat.events`)                                                                           | later Hephaestus (embeddings), Kerykes, Iris                                                                                |
| `pistis.asyncapi.yaml`       | Pistis (`user.created` on `pistis.events`)                                                                                  | Polis (its copy of users)                                                                                                   |
| `polis.asyncapi.yaml`        | Polis (events on `polis.events`)                                                                                            | Hephaestus (organization and project events), Kerykes (membership events); later Pistis and others                          |
| `hephaestus.asyncapi.yaml`   | Hephaestus (task events on `hephaestus.events`; the `task.create` command it receives on `hephaestus.commands`)             | Kairos (`task.created`, `task.create-rejected`), Kerykes (tasks that need people, budgets); later Kriterion, Iris           |

## Authentication in the specs

Every service spec declares the `pistis` bearer scheme (a Pistis access token) as its global `security`, `401` / `403` responses on every operation (`Unauthorized` / `Forbidden` in `common.openapi.yaml`), and an `x-permission` per operation naming what it requires (`../docs/identity.md`). The services enforce it with Krepis's `AuthModule`; keep `x-permission` and the route's decorator in step. Generated clients send a token when given `auth` (e.g. `auth: () => tokens.token()` with a `ServiceTokens`).

## Event types (AsyncAPI)

`*.asyncapi.yaml` describe the events a service publishes. Give each message a `name` (the event type) and an envelope whose `payload` refers to a named schema. The package's `aether-asyncapi-types` command (`bin/asyncapi-types.mjs`) validates a spec with the official AsyncAPI parser and generates, with `json-schema-to-typescript`, an interface per event payload (`organization.created` → `OrganizationCreated`), the `<Service>EventPayloads` map, the `<Service>EventType` union and `<SERVICE>_EVENT_TYPES`. Messages of `receive` operations are commands the service accepts: they get their own `<Service>CommandPayloads`, `<Service>CommandType` and `<SERVICE>_COMMAND_TYPES`, and stay out of the event types:

```bash
aether-asyncapi-types node_modules/@aether-os/contracts/polis.asyncapi.yaml libs/core/src/events/generated/polis-events.gen.ts --name Polis
```

Polis runs it in `pnpm generate:api`; a consumer of another service's events runs it the same way on that spec. Generated files are committed and checked by CI like the OpenAPI ones.

## Regenerating

```bash
pnpm generate:api                        # from the workspace root: every consumer
pnpm --filter hephaestus generate:api    # -> libs/core/src/api/generated/ (types and Zod)
pnpm --filter iris generate:api          # -> lib/api/generated/hephaestus-api.ts
pnpm --filter pistis generate:api        # -> libs/core/src/api/generated/ (types and Zod), libs/core/src/clients/polis/generated/
pnpm --filter polis generate:api         # -> libs/core/src/api/generated/ and libs/core/src/events/generated/
pnpm --filter proxenos generate:api      # -> libs/core/src/api/generated/, clients/polis/generated/, events/generated/
```

Consumers declare `"@aether-os/contracts": "workspace:*"` and read specs from `node_modules/@aether-os/contracts/`, so the scripts keep working if this package is later published to a registry.

Polis and Hephaestus use [`@hey-api/openapi-ts`](https://heyapi.dev) (types and Zod schemas, `openapi-ts.config.ts` in each); Iris still uses [openapi-typescript](https://openapi-ts.dev). Generated files are committed, so builds don't depend on running the generator, and CI fails when they're out of date.

**Target** (agreed, see `../docs/engineering.md`): one generator, [`@hey-api/openapi-ts`](https://heyapi.dev), for TypeScript types, Zod schemas and HTTP clients, in every service and in Iris. It replaces `openapi-typescript` and `openapi-fetch`.

- **Polis, Hephaestus**: Zod schemas generated from the spec, DTOs as one-line `createZodDto(zX)` classes, validated by Krepis's `ZodValidationPipe` and responses checked with `@ZodSerializerDto`. The constraints live only in the spec.
- **Iris**: imports `ApiSchema<'Name'>` / `ApiPaths` from `@/lib/api`.

The organization and project endpoints still appear in `hephaestus.openapi.yaml` because Hephaestus still serves them; remove them there when Hephaestus switches to Polis.

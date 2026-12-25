# Archeion: templates, starter kits and provisioning plans

Status: **design** (2026-12-25), nothing built. Archeion is the catalog of an organization's reusable, versioned definitions (templates and starter kits) and the engine that turns them, with parameters, into a **provisioning plan**: the resources to create in the services that own them, in order, and the files to write. It never creates those resources itself. Read the root `../CLAUDE.md`, `api.md`, `engineering.md` and `identity.md` first; `../archeion/CLAUDE.md` is the service's own page.

The *archeion* was the record office of a Greek city, where its documents were kept and copied from.

## What it is, and what it isn't

| Archeion does | Archeion doesn't |
|---|---|
| Keep an organization's templates and starter kits, in semver versions, immutable once published | Own agents, councils, teams, projects, workflows, policies or work: Agora, Polis, Kairos, Themis and Ergon do |
| Check a template's rendered resource against the owning service's own request schema | Redefine what an agent, a team or a workflow is |
| Render files from a template (Handlebars), deterministically and safely | Run code from a template, reach the network or the filesystem |
| Resolve a starter kit's dependencies to exact versions and check them (cycles, conflicts, compatibility) | Pick "latest" at apply time: a plan names exact versions |
| Produce a provisioning plan: steps for the owning services, their order, the rendered files | Apply the plan: **Initium** does that, with the person's own token (Decisions) |

### Beside what exists

- **Agora, Kairos, Themis** already keep versioned agents, councils, workflows and policy sets. An Archeion template for one of them is **a parameterized request to that service** (Agora's create-agent request, for example), not a second kind of agent. The service stays the owner and checks it again when the plan is applied.
- **Hephaestus's task templates** and **Ergon's work templates** stay where they are: a task template is filled in each time a task starts, a work template each time work is made. Archeion creates them (a step can make a task template), it doesn't replace them.
- **Initium** sets up a new organization step by step, today with steps written in code. It becomes the one that **applies** provisioning plans (Applying plans, below); later its onboarding can offer starter kits ("a software team", "customer support").
- **Faber** generates deployment programs for Aether-os itself. Unrelated: Archeion's files are for the organization's own work (a Laravel application, a NestJS service), not for deploying the platform.

## Decisions

| Question | Decision |
|---|---|
| **Concepts** | Two: **templates** (one resource, or a set of files) and **starter kits** (templates and other starter kits composed, with parameters passed down). **Blueprints are left out** of the first slices: as described they're starter kits with an order, which kits already have. They come back if a real case needs something kits can't say. |
| **Whose catalog** | **The organization's.** Every template and starter kit belongs to one organization (`/v1/organizations/{organizationId}/…`), like everything else. A platform-wide catalog doesn't fit tenancy or Loculus; examples are seeded into an organization (`pnpm seed` in `archeion/`) and organizations can import a package. A shared catalog is an open question. |
| **Who applies a plan** | **Initium, with the person's own token.** It already creates things in Polis and Pylon as the person, step by step, resuming a failed step, and taking over what a lost answer already made. Kairos runs as service accounts, which mustn't hold the roles that make departments or teams, and has no step that calls another service's API; adding one per service is a larger piece (open question). |
| **Archeion's authority** | Reads and writes only its own data. It writes package contents to Loculus with its **own** token (`files:manage`, the organization's own files, as Episteme's attachments) and rendered files to a project with the **caller's** token. It never calls Agora, Polis or the others to create anything. |
| **Resources are checked against their owners' contracts** | A resource template renders the owning service's request body; Archeion checks it with that service's Zod schema, generated from `@aether-os/contracts` (Agora's `zCreateAgentRequest`, Polis's `zCreateTeamRequest`, …). A contract change in the owner shows up as a failed check in Archeion's CI, not as a broken plan. |
| **Identifiers** | Templates, starter kits, versions and plans by UUID (`api.md`). A version also has its `version` (semver, unique per template) as a field; `?version=1.2.0` finds one, but paths take the version's ID. |
| **Versions** | `draft` → `published` → `deprecated`. A draft can change; publishing freezes it (content, package, checksum). Only one draft per template at a time. Deprecated versions are kept and still resolve when named exactly, never through a range. |
| **Determinism** | Same packages (by checksum), same parameters, same resolution → the same plan, byte for byte (sorted keys, sorted steps by their order then key, no timestamps or random IDs inside the rendered content). The plan records the checksum of its inputs. |
| **Code layout** | Like every service: controller → service → TypeORM repository with mappers, Zod DTOs generated from `contracts/archeion.openapi.yaml`, at most 7 injected dependencies. The prompt's bounded contexts become libraries: `catalog`, `packages`, `rendering`, `composition`, `plans`. Validation lives where it belongs (the manifest in `packages`, parameters and resources in `rendering`, the graph in `composition`). |
| **Events** | Through Krepis's outbox on `archeion.events`, so Mnemon records them: `template.created`, `.archived`, `template-version.created`, `.published`, `.deprecated`, the same for `starter-kit.*`, and `provisioning-plan.created`. IDs, names and versions only, never parameters (they may hold anything a person typed). |
| **Package contents** | Never in Postgres beyond the manifest: the package is one archive in Loculus (an organization file), recorded by file ID and SHA-256. |

## Templates

A template is a **package**: a manifest, a JSON Schema for its parameters, and what it renders. There are two kinds of template.

- **Resource templates** render one request to one owning service: `spec.resource` names the service and the resource type, and `templates/resource.yaml.hbs` renders the request body (YAML, turned into JSON).
- **File templates** render a directory of files: `spec.files` names the source directory; file and directory names are templates too; files under `assets/` are copied as they are.

### The package

```
laravel-application/
├── archeion.yaml                  # the manifest
├── schemas/
│   └── parameters.schema.json     # JSON Schema (2020-12) for the parameters
├── templates/                     # rendered: every file ending in .hbs, the suffix dropped
│   ├── composer.json.hbs
│   ├── README.md.hbs
│   ├── .env.example.hbs
│   └── app/{{namespacePath}}/Providers/AppServiceProvider.php.hbs
├── partials/                      # Handlebars partials, by file name without .hbs
│   └── license.hbs
└── assets/                        # copied as they are, never rendered
    └── public/logo.png
```

### The manifest (`archeion.yaml`, `archeion.aether-os.dev/v1`)

```yaml
apiVersion: archeion.aether-os.dev/v1
kind: Template
metadata:
  name: laravel-application          # ^[a-z][a-z0-9-]{1,62}$, unique per organization and kind
  displayName: Laravel Application
  description: Creates a new Laravel application.
  version: 1.0.0                     # semver, no build metadata
  category: software                 # one of the organization's categories, free text for now
  tags: [laravel, php, backend]
spec:
  parameters:
    schema: schemas/parameters.schema.json
  files:                             # a file template; or `resource:` (below), never both
    source: templates/
    partials: partials/
    assets: assets/
  requires:
    archeion: ">=1.0 <2"             # the package format's versions it was written for
```

A resource template:

```yaml
apiVersion: archeion.aether-os.dev/v1
kind: Template
metadata:
  name: backend-developer
  displayName: Backend developer agent
  version: 1.2.0
  category: agents
spec:
  parameters:
    schema: schemas/parameters.schema.json
  resource:
    service: agora                   # the owning service
    type: agent                      # one of the resource types below
    key: "{{name}}"                  # the step's key in a plan (unique in it; rendered)
    request: templates/resource.yaml.hbs
```

**Resource types** (each the owning service's create request, its schema from `@aether-os/contracts`); the first slice supports the first four, the rest come as Initium learns to apply them:

| `service` / `type` | Request | Applied with |
|---|---|---|
| `polis` / `department` | `CreateDepartmentRequest` | `org:manage` |
| `polis` / `team` | `CreateTeamRequest` | `org:manage` |
| `polis` / `project` | `CreateProjectRequest` | `project:create` |
| `agora` / `agent` | `CreateAgentRequest`, with its first version (`CreateAgentVersionRequest`) | `agent:write`, `agent:publish` |
| `agora` / `council`, `themis` / `policy-set`, `kairos` / `workflow`, `kairos` / `automation`, `hephaestus` / `task-template`, `ergon` / `work-template`, `episteme` / `resource` | their create requests | their permissions |

**References between steps.** A resource can name another step's result with `{{ref "steps.<key>.id"}}`, rendered as a placeholder (`"$ref:steps.<key>.id"`) that Initium fills in when it applies the plan. Archeion turns every reference into a dependency of the step (ordering) and refuses a reference to a step that isn't in the plan.

**Limits** (refused when a version is created): 500 files, 10 MiB in all, 1 MiB per file to render, paths of at most 255 characters without `..`, absolute paths, symbolic links or hidden files outside `templates/` and `assets/`; the manifest at most 64 KiB; the parameter schema at most 64 KiB.

## Starter kits

A starter kit composes templates and other starter kits and passes its parameters down. It has no files of its own, only a manifest and a parameter schema.

```yaml
apiVersion: archeion.aether-os.dev/v1
kind: StarterKit
metadata:
  name: software-development-team
  displayName: Software Development Team
  version: 1.0.0
  category: organization
spec:
  parameters:
    schema: schemas/parameters.schema.json
  dependencies:
    - key: team                              # unique in the kit; names the dependency in the plan
      ref: template:software-team@^1.0       # kind:name@constraint
      with:
        name: "{{teamName}}"
    - key: lead
      ref: template:technical-lead@^1.0
      inherit: [model]                       # passes the kit's own `model` parameter down as is
      with:
        teamId: "{{ref 'team.steps.team.id'}}"
    - key: backend
      ref: template:backend-developer@~1.2
      inherit: [model]
    - key: app
      ref: starter-kit:laravel-service@^2    # a kit inside a kit
      when: "{{includeApplication}}"         # left out when false
      with:
        appName: "{{teamName}}-app"
```

**Parameters** (one rule each, no guessing):

1. A dependency's parameters are its own schema's defaults, then the kit's parameters named in `inherit` (same name), then `with` (each value a template over the kit's parameters; a value that's a single `{{name}}` keeps the parameter's type, anything else is text).
2. A name both in `inherit` and in `with` is refused when the kit's version is created (`ARCHEION_PARAMETER_CONFLICT`).
3. A dependency's parameters are checked against its own schema after merging; the kit's parameters against the kit's schema before. Errors name the path through the kit (`app.lead.model`).
4. Nothing is inherited implicitly: a kit's parameter reaches a dependency only through `inherit` or `with`.

## Composition

`POST …/compositions` takes a template or starter kit version, or a name with a constraint, and parameters, and returns the **composition manifest**: every dependency resolved to an exact version, with its package's checksum and its merged parameters. Nothing is rendered yet.

- **Version constraints:** npm's semver ranges (`^1.2`, `~1.2.3`, `>=1 <2`, `1.2.3`), with the `semver` package. A range picks the highest **published** version that satisfies it; deprecated versions only when named exactly; drafts never (only the draft itself, when it's what is composed, to try it out).
- **One version per template in a composition.** Two dependencies asking for the same template with ranges that overlap get the highest version in both; ranges that don't overlap are refused (`ARCHEION_VERSION_CONFLICT`, naming both paths). No two versions side by side: resources would clash.
- **Cycles:** a kit reaching itself, directly or through others, is refused when its version is published and again when composed (`ARCHEION_DEPENDENCY_CYCLE`, with the cycle).
- **Conflicts:** two steps with the same key, or two files with the same path, are refused (`ARCHEION_RESOURCE_CONFLICT`). Keys in a plan are the path of dependency keys (`app.lead`), so the same template twice under different keys is fine.
- **Compatibility:** each package's `requires.archeion` against the format versions Archeion reads.
- **Limits:** 8 levels of nesting, 200 templates in a composition.

## Rendering

Handlebars (`handlebars`), with what a template can reach kept small. **Packages are untrusted input**: anyone with `org:template:write` writes them.

- Compiled with `strict: true` (a missing parameter is an error, not an empty string), `knownHelpersOnly: true`, `noEscape: true` for files (they aren't HTML), prototype access off (Handlebars's default since 4.6, never turned on).
- **Helpers:** only those in Archeion's code, an allowlist: `eq`, `ne`, `and`, `or`, `not`, `default`, `json`, `yaml`, `kebab`, `camel`, `pascal`, `snake`, `upper`, `lower`, `indent`, `join`, `ref`. A package can't register helpers or decorators.
- **Partials:** only the package's own `partials/`; no dynamic partial names.
- **The context** is the merged parameters and nothing else (no environment, no IDs of the caller, no services).
- **Limits:** rendering runs in a worker thread (Node's `worker_threads`) with a 5 s time limit per template and 64 MiB of heap; at most 20 MiB of output per composition. A template that runs over is an error naming it.
- **Binary files:** anything under `assets/`, and any file in `templates/` that doesn't end in `.hbs`, is copied byte for byte. Text is UTF-8; a `.hbs` file that isn't valid UTF-8 is refused.
- **Errors** say which template, which file and line, and what was missing or wrong (`ARCHEION_RENDER_FAILED`, with a list like a `400`'s problems).

`POST …/renders` renders one template version with parameters and returns its output: a resource template's request body, checked against the owner's schema; a file template's files (text inline, binary as base64), up to 5 MiB, for trying a template out.

## Provisioning plans

`POST /v1/organizations/{organizationId}/provisioning-plans` composes, renders and checks everything, then keeps the result as an immutable **plan**: what Initium applies.

```jsonc
{
  "id": "…",
  "organizationId": "…",
  "projectId": "…",                  // where files go and project resources belong; null for organization-wide
  "source": { "kind": "starter-kit", "name": "software-development-team", "versionId": "…", "version": "1.0.0" },
  "composition": [                   // the manifest: every template and kit, its exact version and checksum
    { "path": "lead", "kind": "template", "name": "technical-lead", "versionId": "…", "version": "1.0.3", "sha256": "…" }
  ],
  "steps": [                         // in the order they can be applied (a topological order, ties by key)
    { "key": "team", "service": "polis", "type": "team", "request": { "name": "Platform", "slug": "platform" }, "dependsOn": [] },
    { "key": "lead", "service": "agora", "type": "agent", "request": { "…": "…", "teamId": "$ref:steps.team.id" }, "dependsOn": ["team"] }
  ],
  "files": {                         // a file template's output, kept in the project in Loculus
    "fileId": "…", "sha256": "…", "entries": 42, "bytes": 183211
  },
  "inputsSha256": "…",               // the composition and the parameters: the same plan again has the same value
  "createdBy": "…",
  "createdAt": "…"
}
```

- **Parameters** are kept with the plan, since a plan must be reproducible; the parameter schemas can mark ones as `writeOnly` (a secret), which are refused: Archeion keeps no secrets, and resources that need one (a model key) take it when applied.
- **Files** are one zip in the plan's project in Loculus, uploaded with the **caller's** token (`file:write` in the project), so a person who can't write files there can't make a plan that does. A plan with files needs a project.
- A plan is checked, never applied, by Archeion. Creating the same plan again (same `inputsSha256`) with an `Idempotency-Key` returns the first.

### Applying plans (Initium; step 3)

Initium gets plan applications: `POST /v1/organizations/{organizationId}/plan-applications` with a plan's ID, as the signed-in person, applying each step in order with the person's token (each owner checks its own permission), recording each created ID, filling in `$ref`s, resuming a failed step and taking over what a lost answer already made, exactly as its onboarding steps do. A step the person may not do stops there with the owner's refusal; nothing is rolled back (as onboarding). Files are applied by a `files` step: the zip is unpacked into the project's files (and later, with Proxenos's repository creation, pushed to a new repository). Kerykes tells the person when an application stops on a refusal.

## Storage

- **Postgres** (`archeion` database): `templates` (organization, name, kind `resource` | `files`, category, tags, status `active` | `archived`), `template_versions` (template, `version` with a unique index per template, status, the manifest as `jsonb`, the parameter schema as `jsonb`, the package's file ID, size and SHA-256, who published it and when), `starter_kits` and `starter_kit_versions` (the same, with `dependencies` as `jsonb`), `provisioning_plans` (everything above, `steps` and `composition` as `jsonb`, parameters as `jsonb`). Keyset pagination indexes on each list.
- **Loculus:** each version's package as one zip, an organization file written with Archeion's own token (`files:manage`); plans' files in the project, written with the caller's. `PackageStore` is the port (Loculus behind it, a local directory in tests), so Archeion doesn't depend on Loculus's API in its services.
- A draft's package is replaced when the draft changes; a published one never changes. Archiving a template keeps its versions and packages (plans name them).

## API (sketch; the contract will be `contracts/archeion.openapi.yaml`)

Everything under `/v1/organizations/{organizationId}`, cursor pagination, problem details, only `GET`, `POST`, `PUT`, `DELETE`.

| Route | Does | Permission |
|---|---|---|
| `GET /templates`, `GET /templates/{templateId}` | list (`?kind=`, `?category=`, `?tag=`, `?q=`, `?status=`), read | `org:template:read` |
| `POST /templates`, `PUT /templates/{templateId}`, `POST …/archive` | create (name, kind), change its description, category and tags, archive | `org:template:write` |
| `GET …/versions`, `GET …/versions/{versionId}` (`?version=1.2.0` on the list) | versions, one with its manifest, schema and file list | `org:template:read` |
| `POST …/versions` | a new draft: the package as JSON (`files: [{ path, content, encoding }]`, as Agora's skills take theirs) or a zip already uploaded (`packageFileId`) | `org:template:write` |
| `PUT …/versions/{versionId}` | change the draft (`If-Match`) | `org:template:write` |
| `POST …/versions/{versionId}/publish`, `…/deprecate` | publish (checks it all again), deprecate | `org:template:publish` |
| `GET …/versions/{versionId}/package` | a signed download URL for the package (Loculus) | `org:template:read` |
| the same under `/starter-kits` | | |
| `POST /validations` | checks a package or a manifest without keeping anything | `org:template:read` |
| `POST /renders` | renders one version with parameters (Rendering) | `org:template:read` |
| `POST /compositions` | resolves and checks, returns the manifest | `org:template:read` |
| `POST /provisioning-plans`, `GET /provisioning-plans`, `GET …/{planId}` | make a plan (`Idempotency-Key`), list, read | `org:template:read`, and `file:write` in the project for files (checked by Loculus) |

**Permissions** (Krepis's table): `org:template:read` (every member), `org:template:write` (owner, admin, member), `org:template:publish` (owner, admin). Whether a person may apply a plan is decided by each owning service when Initium applies it, never by Archeion.

## Tenancy, health, operations

- Organizations and projects from Polis's events (a copy of their status, as Hephaestus's `libs/tenancy`): writes refused while an organization is suspended, plans refused for an archived project.
- Port **3020**, database `archeion`, package `@aether-os/archeion`, exchange `archeion.events`. `/health`: the database, RabbitMQ, Pistis, Loculus.
- Faber's `faber.yaml`, its Dockerfile written by `faber image`, the all-in-one image, Uptime Kuma, Dashy, `pnpm env:sync`, CI: as every NestJS service.
- Krepis's `RateLimitModule`, with named limits on renders, compositions and plans (they're the expensive routes).

## Iris and Atlas

- **Atlas** (owners and admins): the organization's catalog: templates and starter kits by category, their versions, publishing and deprecating, archiving; importing a package (a folder or zip, as Iris's skills form reads one).
- **Iris:** a project's **Start from a kit**: choose a starter kit, fill in its parameters (a form from its JSON Schema: strings, numbers, booleans, enums, arrays of strings; anything else as JSON), see the plan (its steps in sentences, its files as a tree), and apply it (through Initium). Writing packages stays a developer's job for now: a package is files, edited in a repository and imported.

## Examples and the end-to-end check

Seeded into an organization (`pnpm seed`), kept in `archeion/examples/`:

- `laravel-application` (a file template: `composer.json`, `README.md`, `.env.example`, a service provider under a namespace path, a logo),
- `nestjs-service` (a file template, following `engineering.md`'s layout),
- `technical-lead`, `backend-developer` (Agora agent templates), `software-team` (a Polis team template),
- `software-development-team` (a starter kit of the team, both agents and, optionally, `laravel-service`),
- `laravel-service` (a starter kit of the Laravel template and a project template).

The end-to-end check (`test/plans.e2e-spec.ts`): register the Laravel template from its folder, render it with parameters and check the files, compose it into `laravel-service` and `software-development-team`, make a plan, and check that it names every resolved version and checksum, that its steps are in order with their references, that its files' zip holds what was rendered, and that the same request again gives the same `inputsSha256`.

## Build order

1. **Contract and catalog:** `contracts/archeion.openapi.yaml` and `.asyncapi.yaml`; the service shell (as Kriterion's), Krepis's permissions, tenancy; templates and starter kits, versions, publishing and deprecating; packages in Loculus; events. Iris and Atlas don't change yet.
2. **Rendering, composition and plans:** the Handlebars engine in a worker, parameters, the resource checks against the owners' schemas, composition, plans with their files; the examples, the seed and the end-to-end check.
3. **Applying plans in Initium:** plan applications for the four first resource types and files; Iris's **Start from a kit**; Atlas's catalog pages.
4. **More resource types** (councils, policy sets, workflows, automations, task and work templates, Episteme resources), and Initium's onboarding offering starter kits.

## Open questions

1. **A shared catalog.** Templates every organization can use (published by the platform, or one organization sharing with others). Needs a home outside tenancy and in Loculus; until then, examples are seeded and packages imported.
2. **Unattended plans.** Applying a plan from Kairos (an automation making a project from a kit) needs a service account allowed to create what the plan creates and a Kairos step per service. Worth it once there's a case.
3. **Updating what a plan made.** A newer template version could produce a plan that changes existing resources (a new agent version, a changed team). Today a plan only creates. Diffing against what exists would need each owner's read API and a notion of "the resource this template made".
4. **Repositories.** Pushing a file template's output to a new GitHub repository needs repository creation in Proxenos (`../docs/git.md`); until then the files go to the project in Loculus.
5. **Blueprints.** Back in if a case needs more than a starter kit's order and parameters, such as describing how already-existing resources fit together.

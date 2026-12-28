# Archeion: templates, starter kits and provisioning plans

Status: **design** (2026-12-25); build steps 1 to 4, the catalog, rendering and composition, scaffolds on tasks, and provisioning plans with new projects from kits, are built (Build order). Archeion is the catalog of an organization's reusable, versioned definitions (templates and starter kits) and the engine that turns them, with parameters, into a **provisioning plan**: the resources to create in the services that own them, in order, and the files to write. It never creates those resources itself. Read the root `../CLAUDE.md`, `api.md`, `engineering.md` and `identity.md` first; `../archeion/CLAUDE.md` is the service's own page.

The *archeion* was the record office of a Greek city, where its documents were kept and copied from.

**What it's for:** the predictable part of a piece of work is done from a template, and agents start from that instead of writing boilerplate:

- **A new project from a starter kit:** choose a kit (a Laravel application, a NestJS service, a customer support team), fill in its parameters, and the project gets its resources (agents, a team, automations) and its base code, scaffolded in its repository, without an agent writing either.
- **A task from a template with a scaffold:** "a new feature in a Laravel project" first writes the controller, service, repository and test skeletons from a template, then the agent implements the feature in those files.
- **A deliverable from a kit:** "a presentation" scaffolds a basic Slidev app with the kit's theme, and the agent writes the slides.

## What it is, and what it isn't

| Archeion does | Archeion doesn't |
|---|---|
| Keep an organization's templates and starter kits, in semver versions, immutable once published | Own agents, councils, teams, projects, workflows, policies or work: Agora, Polis, Kairos, Themis and Ergon do |
| Check a template's rendered resource against the owning service's own request schema | Redefine what an agent, a team or a workflow is |
| Render files from a template (Handlebars), deterministically and safely | Run code from a template, reach the network or the filesystem |
| Resolve a starter kit's dependencies to exact versions and check them (cycles, conflicts, compatibility) | Pick "latest" at apply time: a plan names exact versions |
| Produce a provisioning plan: steps for the owning services, their order, the rendered files | Apply the plan: **Initium** creates the resources with the person's own token, **Hephaestus** writes the files into a task's sandbox (Decisions) |

### Beside what exists

- **Agora, Kairos, Themis** already keep versioned agents, councils, workflows and policy sets. An Archeion template for one of them is **a parameterized request to that service** (Agora's create-agent request, for example), not a second kind of agent. The service stays the owner and checks it again when the plan is applied.
- **Hephaestus's task templates** and **Ergon's work templates** stay where they are: a task template is filled in each time a task starts, a work template each time work is made. Archeion doesn't replace them; a task template can name an Archeion file template as its **scaffold** (Scaffolds on tasks, below), its inputs filling in the scaffold's parameters, and a plan can create task templates.
- **Initium** sets up a new organization step by step, today with steps written in code. It becomes the one that **applies** provisioning plans (Applying plans, below); later its onboarding can offer starter kits ("a software team", "customer support").
- **Faber** generates deployment programs for Aether-os itself. Unrelated: Archeion's files are for the organization's own work (a Laravel application, a NestJS service), not for deploying the platform.

## Decisions

| Question | Decision |
|---|---|
| **Concepts** | Two: **templates** (one resource, or a set of files) and **starter kits** (templates and other starter kits composed, with parameters passed down). **Blueprints are left out** of the first slices: as described they're starter kits with an order, which kits already have. They come back if a real case needs something kits can't say. |
| **Whose catalog** | **The organization's, and a shared catalog** (2026-12-26). Every organization's own templates and starter kits belong to it (`/v1/organizations/{organizationId}/…`). Beside them, the **shared catalog** holds the platform's own, which every organization can use, read-only (The shared catalog, below): a new organization starts with kits to make its first project from. `pnpm seed` still copies the examples into an organization, for changing them there. |
| **Who applies a plan's resources** | **Initium, with the person's own token.** It already creates things in Polis and Pylon as the person, step by step, resuming a failed step, and taking over what a lost answer already made. Kairos runs as service accounts, which mustn't hold the roles that make departments or teams, and has no step that calls another service's API; adding one per service is a larger piece (open question). |
| **Who writes files** | **Hephaestus, as the first step of a task** (Scaffolds on tasks). Files belong in a repository or a task's workspace, not in Archeion, and Hephaestus already checks repositories out into sandboxes, commits as Aether-os, pushes to the task tree's branch and opens the pull request. Archeion renders; Hephaestus unpacks the result into the sandbox and commits it before the agent runs. A new project's base code is a task too: the plan's `hephaestus` / `task` step with a scaffold. |
| **Scaffolds are versioned and pinned** | A task records the exact template version and parameters of its scaffold when it's created (as it pins its agent version), so every run of it scaffolds the same files. |
| **Archeion's authority** | Reads and writes only its own data. It writes package contents to Loculus with its **own** token (`files:manage`, the organization's own files, as Episteme's attachments) and rendered files to a project with the **caller's** token. It never calls Agora, Polis or the others to create anything. |
| **Resources are checked against their owners' contracts** | A resource template renders the owning service's request body; Archeion checks it with that service's Zod schema, generated from `@aether-os/contracts` (Agora's `zCreateAgentRequest`, Polis's `zCreateTeamRequest`, …). A contract change in the owner shows up as a failed check in Archeion's CI, not as a broken plan. |
| **Identifiers** | Templates, starter kits, versions and plans by UUID (`api.md`). A version also has its `version` (semver, unique per template) as a field; `?version=1.2.0` finds one, but paths take the version's ID. |
| **Versions** | `draft` → `published` → `deprecated`. A draft can change; publishing freezes it (content, package, checksum). Only one draft per template at a time. Deprecated versions are kept and still resolve when named exactly, never through a range. |
| **Determinism** | Same packages (by checksum), same parameters, same resolution → the same plan, byte for byte (sorted keys, sorted steps by their order then key, no timestamps or random IDs inside the rendered content). The plan records the checksum of its inputs. |
| **Code layout** | Like every service: controller → service → TypeORM repository with mappers, Zod DTOs generated from `contracts/archeion.openapi.yaml`, at most 7 injected dependencies. The prompt's bounded contexts become libraries: `catalog`, `packages`, `rendering`, `composition`, `plans`. Validation lives where it belongs (the manifest in `packages`, parameters and resources in `rendering`, the graph in `composition`). |
| **Events** | Through Krepis's outbox on `archeion.events`, so Mnemon records them: `template.created`, `.archived`, `template-version.created`, `.published`, `.deprecated`, the same for `starter-kit.*`, and `provisioning-plan.created`. IDs, names and versions only, never parameters (they may hold anything a person typed). |
| **One schema per package** | (2026-12-25) A template or starter kit has **one** parameter schema, the root of everything it renders. Files don't carry schemas of their own: a file that renders from part of the model points into it (`each`, `context`) and is included on a condition (`when`), with JSON pointers that are checked against the root schema; the schema of what such a file sees is the root schema's at that pointer. A file may state it, for documentation and editors, only as a `$ref` into the root schema, never as a separate document, so two schemas can't drift apart. |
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

**Resource types** (each the owning service's create request, its schema from `@aether-os/contracts`); all of them are supported; others come as Initium learns to apply them:

| `service` / `type` | Request | Applied with |
|---|---|---|
| `polis` / `department` | `CreateDepartmentRequest` | `org:manage` |
| `polis` / `team` | `CreateTeamRequest` | `org:manage` |
| `polis` / `project` | `CreateProjectRequest` | `project:create` |
| `agora` / `agent` | `CreateAgentRequest`, with its first version (`CreateAgentVersionRequest`) | `agent:write`, `agent:publish` |
| `agora` / `skill` | `CreateSkillRequest` (its files), made with its first version (`1`); an agent version pins it by name, `{{ref "<key>" "name"}}` | `agent:write` |
| `kairos` / `automation` | `AutomationRequest`, in the plan's project (the step's `projectId`: the project the plan makes or names, else the composition's only one; `PLAN_INVALID` otherwise), after it | `automation:manage` in the project |
| `hephaestus` / `task-template` | `CreateTaskTemplateRequest` without `projectId`: a task template and its first version, in the plan's project (a `scaffold` naming a template, `{{input}}` placeholders escaped in the request, `\{{feature}}`, so Hephaestus fills them in per task) | `task-template:manage` in the project |
| `ergon` / `work-template` | `WorkTemplateRequest` without `projectId`, in the plan's project | `work:write` in the project |
| `agora` / `council` | `CreateCouncilRequest`, with its first version (`CreateCouncilVersionRequest`, its facilitator and members the plan's agents, `{{ref "<key>" "id"}}`), published when applied; an existing council of the same `key` the person made is taken over | `council:write`, `council:publish` |
| `kairos` / `workflow` | `WorkflowRequest`, with its first version (`WorkflowVersionRequest`), in the plan's project, published when applied; an automation starts it with `{{ref "<key>" "id"}}` (the workflow's own `{{trigger.*}}` placeholders escaped, `\{{trigger.issue.title}}`) | `automation:manage` in the project |
| `themis` / `policy-set` | `CreatePolicySetRequest` without `projectId`, with its first version (`PolicySetVersionRequest`), checked by OPA and published when applied; a `project` set is the plan's project's, an `organization` or `agent` set needs no project; an agent version pins an `agent` set's version with `{{ref "<key>" "versionId"}}` | `org:policy:write` (`policy:write` in the project for a `project` set) |
| `episteme` / `resource` | `KnowledgeResourceCreateRequest` without `projectId`, `departmentId` and `stewards`: a resource of the plan's project, its first version a **draft** that people review and publish; the person applying the plan is its owner steward (their Polis person, which they must have) | `org:knowledge:draft` |

**References between steps.** A resource can name another step's result with `{{ref "<key>" "id"}}` (or another field Initium records for it: a skill's `name`, the `versionId` of an agent's, council's, workflow's or policy set's first version) (the key of a dependency of the same kit: a sibling in a resource template, one of the kit's own dependencies in its `with`), rendered as a placeholder (`$ref:steps.<key path>.id`, the whole value) that Initium fills in when it applies the plan. Archeion turns every reference into a dependency of the step (ordering, a loop refused as `DEPENDENCY_CYCLE`) and refuses a reference to a step that isn't in the plan (`RENDER_FAILED`). While a request is checked against its owner's schema, references stand in for IDs.

**Files rendered from part of the model.** By default every file under `templates/` is rendered once, with the whole model (the parameters, merged and checked). `spec.files.entries` changes that for the files it names, by their path under `templates/`:

```yaml
spec:
  parameters:
    schema: schemas/parameters.schema.json   # the root schema: appName, namespace, entities[], withTests, …
  files:
    source: templates/
    entries:
      - source: "app/Http/Controllers/{{pascal name}}Controller.php.hbs"
        each: /entities                      # rendered once per entity, with that entity as its context
      - source: "tests/Feature/{{pascal name}}Test.php.hbs"
        each: /entities
        when: /withTests                     # only when withTests is true
      - source: config/features.php.hbs
        context: /features                   # rendered once, with the model's `features` as its context
        schema: { $ref: "schemas/parameters.schema.json#/properties/features" }   # optional, documentation only
```

- **`each`** (a JSON pointer to a list) renders the file once per item, the item as its context; **`context`** (a JSON pointer) renders it once with that part of the model; at most one of the two. In both, `@root` is the whole model and, with `each`, `@index` the item's position. The file's path is rendered with the same context, and two items rendering the same path are refused (`RESOURCE_CONFLICT`).
- **`when`** (a JSON pointer to a boolean) leaves the file out unless the value is true; with `each`, it's read from the root, not the item.
- **Checked when the version is created** (problems of `PACKAGE_INVALID`): each pointer resolves in the root schema (through `properties`, `items` and local `$ref`s), `each` to an `array`, `when` to a `boolean`; an entry names a file that exists under `templates/`; `schema` is only a `$ref` to the root schema's own file and, if given, must be the schema at the entry's pointer.

**Files that exist already.** A scaffold is often written into an existing repository (a feature into a Laravel application), so each file says what happens when its path exists: `spec.files.conflicts` sets the default and `spec.files.rules` overrides it by path (glob): `refuse` (the default: the scaffold fails, naming the files, and nothing is written), `skip` (the existing file stays), `replace`. Files are never merged or appended to: changing existing code is the agent's work. A scaffold's paths are relative to where it's written (`path`, below) and may not leave it.

**Limits** (refused when a version is created): 500 files, 10 MiB in all, 1 MiB per file to render, paths of at most 255 characters without `..`, absolute paths, symbolic links or hidden files outside `templates/` and `assets/`; the manifest at most 64 KiB; the parameter schema at most 64 KiB.

## Starter kits

A starter kit composes templates and other starter kits and passes its parameters down. It may also have **files of its own** (`spec.files`, exactly as a file template's: `templates/`, `partials/`, `assets/`, `entries`, conflicts), rendered with the kit's own parameters, so a small kit (a Slidev presentation with its theme) needs no separate template. Files used by more than one kit belong in a file template the kits depend on, not copied into each.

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
        teamId: '{{ref "team" "id"}}'
    - key: backend
      ref: template:backend-developer@~1.2
      inherit: [model]
    - key: app
      ref: starter-kit:laravel-service@^2    # a kit inside a kit
      path: app/                             # its files under app/
      when: /includeApplication              # a boolean among the kit's parameters; left out unless true
      with:
        appName: "{{teamName}}-app"
```

**Parameters** (one rule each, no guessing):

1. A dependency's parameters are its own schema's defaults, then the kit's parameters named in `inherit` (same name), then `with` (each value a template over the kit's parameters; a value that's a single `{{name}}` keeps the parameter's type, anything else is text).
2. A name both in `inherit` and in `with` is refused when the kit's version is created (a problem of `PACKAGE_INVALID`).
3. A dependency's parameters are checked against its own schema after merging; the kit's parameters against the kit's schema before. Errors name the path through the kit and where in the parameters (`app.lead:/model`).
4. Nothing is inherited implicitly: a kit's parameter reaches a dependency only through `inherit` or `with`.
5. `when` is a JSON pointer to a boolean among the kit's parameters (checked against its schema when the version is created); the dependency is left out, and never resolved, unless it's `true`. `path` puts the dependency's files under a directory of the kit's.

## Composition

`POST …/compositions` takes a template or starter kit version, or a name with a constraint, and parameters, and returns the **composition manifest**: every dependency resolved to an exact version, with its package's checksum and its merged parameters. Nothing is rendered yet.

- **Version constraints:** npm's semver ranges (`^1.2`, `~1.2.3`, `>=1 <2`, `1.2.3`), with the `semver` package. A range picks the highest **published** version that satisfies it; deprecated versions only when named exactly; drafts never (only the draft itself, when it's what is composed, to try it out).
- **One version per template in a composition.** Two dependencies asking for the same template with ranges that overlap get the highest version in both; ranges that don't overlap are refused (`VERSION_CONFLICT`, naming both paths). No two versions side by side: resources would clash.
- **Cycles:** a kit reaching itself, directly or through others, is refused when its version is published and again when composed (`DEPENDENCY_CYCLE`, with the cycle).
- **Conflicts:** two steps with the same key, or two files with the same path, are refused (`RESOURCE_CONFLICT`). Keys in a plan are the path of dependency keys (`app.lead`), so the same template twice under different keys is fine.
- **Compatibility:** each package's `requires.archeion` against the format versions Archeion reads.
- **Limits:** 8 levels of nesting, 200 templates in a composition.

## Rendering

Handlebars (`handlebars`), with what a template can reach kept small. **Packages are untrusted input**: anyone with `org:template:write` writes them.

- Compiled with `strict: true` (a missing parameter is an error, not an empty string), `knownHelpersOnly: true`, `noEscape: true` for files (they aren't HTML), prototype access off (Handlebars's default since 4.6, never turned on).
- **Helpers:** only those in Archeion's code, an allowlist: `eq`, `ne`, `and`, `or`, `not`, `default`, `json`, `yaml`, `kebab`, `camel`, `pascal`, `snake`, `upper`, `lower`, `indent`, `join`, `ref`. A package can't register helpers or decorators.
- **Partials:** only the package's own `partials/`; no dynamic partial names.
- **The context** is the merged parameters and nothing else (no environment, no IDs of the caller, no services): the whole model, or for a file with `each` or `context` the part it points at, with the whole model as `@root`.
- **Limits:** rendering runs in a worker thread (Node's `worker_threads`) with a 5 s time limit per template and 64 MiB of heap; at most 20 MiB of output per composition. A template that runs over is an error naming it.
- **Binary files:** anything under `assets/`, and any file in `templates/` that doesn't end in `.hbs`, is copied byte for byte. Text is UTF-8; a `.hbs` file that isn't valid UTF-8 is refused.
- **Errors** say which template, which file and line, and what was missing or wrong (`RENDER_FAILED`, with a list like a `400`'s problems).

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
    { "key": "lead", "service": "agora", "type": "agent", "request": { "…": "…", "teamId": "$ref:steps.team.id" }, "dependsOn": ["team"] },
    { "key": "app", "service": "hephaestus", "type": "task", "request": {
        "title": "Set up the Laravel application", "agentId": "$ref:steps.builder.id",
        "repository": { "linkId": "$ref:steps.repository.id" },
        "scaffold": { "templateVersionId": "…", "parameters": { "appName": "billing" } } },
      "dependsOn": ["builder", "repository"] }
  ],
  "inputsSha256": "…",               // the composition and the parameters: the same plan again has the same value
  "createdBy": "…",
  "createdAt": "…"
}
```

- **Parameters** are kept with the plan, since a plan must be reproducible; the parameter schemas can mark ones as `writeOnly` (a secret), which are refused: Archeion keeps no secrets, and resources that need one (a model key) take it when applied.
- **Files** aren't rendered into a plan: a file template in a kit becomes a `hephaestus` / `task` step with a `scaffold` (the template version and its merged parameters), which Hephaestus renders and commits when the task runs (Scaffolds on tasks). The kit names the agent that task runs (one that installs the dependencies, runs the tests and opens the pull request, say) and its instructions.
- A plan is checked, never applied, by Archeion. Creating the same plan again (same `inputsSha256`) with an `Idempotency-Key` returns the first.

**As built** (`../archeion/libs/plans`, `buildPlan`): `POST …/provisioning-plans` takes `source` (a version ID, any status, or a ref), `parameters`, and either `projectId` (an existing project) or `project` (`name`, `slug`, `description`, `departmentId`: a new one), and either `setupAgentId` (an existing agent for the setup task) or `setupAgent` (a new one: `source`, a template that makes exactly one Agora agent and no files, and its `parameters`; the onboarding asks for the shared `setup-agent`); it's made once per caller and `Idempotency-Key`, kept immutable (`provisioning_plans`) and announced (`provisioning-plan.created`). Its steps, in order:

1. `project` (`polis` / `project`, from `project`), when a new project is asked for;
2. with `setupAgent`, a `setupAgent` step (`agora` / `agent`, the template's rendered request) first, then the composition's resources, as composed (`$ref:steps.<key>.id` between them; an agent's request may carry `version`, its first version, published when applied);
3. `setup` (`hephaestus` / `task`), when the composition makes files: `{ title, description, agentId, scaffold: { templateVersionId, parameters, inputsSha256 } }` with `projectId` the project (an ID or `$ref:steps.project.id`). Its title and instructions are the root's **`spec.setup`** (`title`, `instructions`: templates over the root's merged parameters; `agent`: a dependency key whose step makes an agent, a kit's only), else `Set up <name>` and a default text; its agent is the kit's `setup.agent`, else `setupAgentId`, else `$ref:steps.setupAgent.id` (`SETUP_AGENT_KEY`). A root with its own `setup.agent`, or one making no files, refuses `setupAgent` (`PLAN_INVALID` at `setupAgent`), and so does a template that isn't one agent (at `setupAgent.source`); both `setupAgentId` and `setupAgent` are `400`.

Refusals are `PLAN_INVALID` with every problem (a `project` or `setup` key the composition already has, a draft root that makes files, files without a project or with several, `setup.agent` not an agent step, no agent for the setup task), or the composition's own codes. The service account and repository aren't in a plan: they're chosen when it's applied. `plan.files` lists what the setup task writes (paths, sizes, checksums, conflict modes), without contents.

### Applying plans (Initium)

Built (`../initium/libs/applications`, `../initium/CLAUDE.md`): `POST /v1/organizations/{organizationId}/plan-applications` with `{ planId, serviceAccountId?, repositoryId? }`, as the signed-in person with a token for the organization, applies the plan's steps in order with the person's token (each owner checks its own permission), synchronously, and answers with the application, `completed` or `stopped`. One application per plan (applying it again returns it). The steps are snapshotted from the plan when it starts; each result is recorded as it comes back (never a transaction across a call), and later steps get it where the plan says `$ref:steps.<key>.id`:

- **Polis** (`department`, `team`, `project`): a slug Polis has already is taken over when the person made it (a lost answer), as onboarding does;
- **Agora** (`agent`): the agent, its first version and publishing it, each recorded, so resuming goes on from the part that failed;
- **Polis** (`project-role`): with a setup task, an `access` step right after the plan's project makes its service account the project's `editor` (a role it has already is taken over), since Pistis issues a task token only for a role in the task's project;
- **Proxenos**: with `repositoryId`, a `repository` step after that (first for an existing one) links the repository (an existing link taken over), and the setup task works in it (`repository: { linkId }`);
- **Hephaestus** (`task`): the setup task, as `serviceAccountId` (required when the plan has one), with the idempotency key `plan-application:<id>:<key>`; Hephaestus checks the scaffold's `inputsSha256` against what it composes now, so the task writes the files the plan showed. A task for an agent Agora has just published waits for Hephaestus's copy (a few tries a second apart).

A refusal or an owner not answering stops the application at that step, its `error` the owner's status, code and detail (`plan-application.stopped`); `POST …/{applicationId}/resume` goes on from there; nothing is rolled back. `plan-application.completed` when every step is done. Not yet: Kerykes telling the person when one stops, and the team and automation steps (more resource types, step 5).

## Scaffolds on tasks (Hephaestus)

A task can start from files rendered by an Archeion file template or a starter kit with files, before its agent runs (built: Hephaestus's `libs/tasks/src/scaffold-pins.ts` and `libs/runner/src/task-scaffolds.ts`).

- **Creating:** `scaffold: { templateVersionId | ref, parameters?, path? }` on a top-level task (the HTTP API, `task.create` commands, task templates, plans' setup tasks, with the plan's `inputsSha256`, which must still match). Exactly one of `templateVersionId` (a published or deprecated version of the organization's) and `ref` (`template:<name>@<range>` or `starter-kit:<name>@<range>`, its highest published version now). Hephaestus composes it in Archeion (`POST …/compositions`, with **Hephaestus's own token**, `platform:read`: Archeion's compositions take platform tokens, its renders don't) and pins what came back: the exact version, its kind, name and semver, the parameters with defaults filled in (the root's merged ones), `path` and `inputsSha256`. A draft, a composition that makes no files (its resources are ignored: a plan makes them), parameters its schema refuses or a version that isn't the organization's is `TASK_SCAFFOLD_INVALID` (with Archeion's problems); Archeion not answering is `503`; without `ARCHEION_URL` no task can have one. The agent version must have a sandbox (`runtime.sandboxRequired`, and not a routine), and a subtask can't have one (it works in its parent's tree, which has it). Pinned once per idempotency key, like knowledge and judges.
- **Task templates:** a template's `scaffold` (`TemplateScaffold`: its `path` may hold placeholders) takes `{{input}}` placeholders in its parameters' strings and its path, which must be declared inputs; a task from it fills them in (the path then checked as a request's), and pins the result. A project template inherits the scaffold of what it extends and can't name another (`TASK_TEMPLATE_INVALID`). So "a new Laravel feature" is a task template whose inputs are the feature's name and description.
- **Running** (`TaskScaffolds`, from `ExecutionPreparer.scaffold` after the checkout and before the input files): in a repository, a commit with the scaffold's trailer already on the checkout (`git log --grep "Aether-Scaffold: <id>"`, the tree's branch after an earlier execution) means it's there: nothing is rendered again (`alreadyApplied`). Otherwise Hephaestus asks Archeion to render it (`POST …/renders?as=zip` with `projectId`, with the **task's own token**: Archeion uploads the deterministic zip to the task's project in Loculus with that token, so its `org:template:read` and `file:write` decide, and answers with `archive` (file ID, name, size, SHA-256) and each file's conflict mode, without contents); Hephaestus fetches the zip as it fetches input files (its checksum checked), and writes each file under the directory: `path` relative to `/workspace/repo` with a repository (its root by default), else to `/workspace` (`/workspace/app` by default). Conflict modes: any file that exists with `refuse` fails the execution before anything is written, naming them; `skip` leaves it; `replace` overwrites it. In a repository the written files that `.gitignore` doesn't ignore are committed as Aether-os (`Scaffold <name>@<version>`, then `Aether-Scaffold: <templateVersionId>` and `Aether-Task`), so the agent's commits come after it and the pull request carries both. The execution records what happened (`scaffold`: directory, the zip's file ID and checksum, written, skipped and replaced paths, the commit, `alreadyApplied`), and its activity log says so.
- **The agent** is told what was scaffolded (the template or kit, its parameters as data, the files written, replaced and left, the commit) in a "Starting point" section of its prompt (`withStartingPoint`), and to build on those files rather than write them again.
- **Failures:** Archeion refusing the render (`400`, `404`, `409`: parameters no longer valid, a version gone) or a refused conflict fails the execution without retrying (`scaffold_failed`, a new failure reason of executions and tasks); the token refused is `access_denied`; Archeion or Loculus not answering is a retryable infrastructure failure.
- **Without a repository** (the presentation): the files are in the sandbox's `/workspace/app` for the run only; the task's deliverables say what comes out (a `file` deliverable such as the built slides, through `submit_file`), as for any task without a repository.
- **Iris:** the new-task form's **Starting point** (Archeion's published file templates and starter kits, the parameters a field each from the chosen version's JSON Schema, or as JSON, the path), the template form's (placeholders allowed), and the task page's scaffold and what each execution's wrote.

## Where it's used

1. **A new project from a starter kit** (Atlas's new project, later Initium's onboarding): choose a kit, fill in its parameters (a form from its JSON Schema), choose the repository its code goes to (one of the GitHub installation's repositories; a new one once Proxenos can create repositories) and the service account its tasks run as, see the plan, apply it. Initium creates the project, links the repository, creates the kit's agents, team and automations, and starts the scaffolding task; its pull request is the project's base code.
2. **A task with a scaffold** (Iris's new-task form and task templates): "New Laravel feature" from a task template whose scaffold is `laravel-feature` (a controller, service, repository, request, test and route file for the feature's name); the agent implements it in those files.
3. **A deliverable from a kit**: "A presentation" from a task template whose scaffold is `slidev-presentation` with the organization's theme as a parameter (`theme`, a default in the template or the kit); the agent writes the slides and submits the built output.

## The shared catalog

Templates and starter kits every organization can use, the platform's own (built 2026-12-26). Decided:

- **What's in it:** the packages in `SHARED_CATALOG_DIR` (a directory of package directories), by default the examples Archeion ships with (`archeion/examples/`); `none` turns it off. Deploying another directory is how an operator offers their own kits. **Archeion loads it when it starts** (`SharedCatalogLoader`): each package becomes a shared template or kit, its version added and published unless it's there already; templates first, then kits, again while one waits for a dependency another one publishes (one left waiting stays a draft and is logged). Instances starting together take turns (a Postgres advisory lock). A package that doesn't load is logged; Archeion starts all the same.
- **Published versions never change:** a package changed without a new version is reported and the published one kept; a version no longer in the directory stays (tasks and plans pin versions by ID). Deprecating a shared version isn't offered yet.
- **No write API:** the shared catalog is configuration, reviewed where the directory lives, not something a person changes through Archeion. Users never hold platform permissions, and no organization should publish for every other. Organizations share with each other through offers instead (Sharing between organizations).
- **Storage:** the same tables as an organization's, under a reserved organization ID (`00000000-0000-0000-0000-000000000000`, `SHARED_CATALOG`) that no organization has and no token carries; the API shows it as a null `organizationId`. Its packages are kept in Archeion's own database (`shared_packages`, `bytea`): Loculus keeps files only for organizations Polis knows, and there are few shared packages, 10 MiB at most each. No events: it's no organization's change, and Mnemon records organizations'.
- **Reading it:** `GET /v1/shared/templates`, `/v1/shared/starter-kits` (the same filters and cursors), an item, its versions and one version, for any valid token (people, service accounts, platform services). No package download.
- **Resolving:** a reference (`template:<name>@<range>`) resolves in the organization's own catalog first and, only when it has no active item of that name, in the shared catalog. An organization's item of the same name takes the shared one's place in its references (it can't add versions to a shared item); a **shared kit's own dependencies resolve only in the shared catalog**, so an organization's items never stand in for them. Compositions, renders and provisioning plans also take a shared version by ID (published or deprecated, never a draft), which is how Hephaestus pins a shared scaffold and Initium applies a plan from a shared kit: nothing else changes for them.
- **Where people see it:** Atlas's Templates & kits lists the shared kits and templates after the organization's (a kit's page and **New project from this kit** work for both), and the onboarding's last step opens it; Iris's scaffold choices list shared file templates and kits after the organization's and what it accepted from other organizations, leaving out those it has one of already.

## Sharing between organizations

One organization offering its templates and starter kits to another (built 2026-12-27). The shared catalog stays the platform's; this is between two organizations that know each other, each deciding for itself. Decided:

- **Offers, accepted by the other side.** An organization's owners and admins (`org:template:publish`) offer one of its active items to another organization by that organization's ID (`POST …/templates/{templateId}/shares`, `…/starter-kits/{starterKitId}/shares`, `{ organizationId }`): a **share**, `offered`. The other organization's owners and admins accept it (`accepted`) or decline it (`declined`) (`POST /v1/organizations/{organizationId}/catalog-shares/{shareId}/accept`, `/decline`); either can change their mind (an accepted share declined, a declined one accepted). The offering organization revokes it whenever it likes (`…/shares/{shareId}/revoke`, `revoked`, final; offering again reopens the same share as `offered`). Nothing reaches an organization that didn't accept it, so nobody can push kits into another's catalog.
- **Whom to:** an organization Polis knows (`404` otherwise), not the item's own (`400`). Archeion learns of it through Polis with its own token and keeps both organizations' names on the share as they were when it was offered (so each side sees whose it is without reading the other's organization). One share per item and organization.
- **What the other organization sees:** while a share is `offered` or `accepted`, the item and its published and deprecated versions (never a draft): `GET …/catalog-shares` (what was offered to it, `revoked` ones left out; filters by status and kind), `…/catalog-shares/{shareId}`, `…/versions`, `…/versions/{versionId}` (manifest, parameters, files' paths and sizes; no package download). Offered, it can look before it decides; only accepted, it can use it.
- **Using it:** an accepted share's versions compose, render and make plans by ID like the organization's own (published or deprecated), which is also how Hephaestus pins one as a task's scaffold and Initium applies a plan from one. By name, a reference resolves in the organization's own catalog, then its **accepted shares**, then the platform's shared catalog. Two accepted shares of the same kind and name would make a name ambiguous, so accepting the second is refused (`CATALOG_SHARE_NAME_TAKEN`); the organization's own item of that name simply wins.
- **A shared kit brings its dependencies:** a root from another organization resolves its dependencies in its owner's catalog (its own items, then the platform's), never the receiving organization's, and never the owner's own accepted shares: what a third organization shared with the owner isn't passed on to anyone else. A kit that depends on something shared with its owner can be offered, but the receiving organization can't compose it (`DEPENDENCY_UNRESOLVED`).
- **After it ends:** a revoked or declined share's versions no longer compose; what was made from them stays (projects, agents, files), but a task whose scaffold pinned one fails to render it. Archiving the item (below) leaves its shares: its versions still compose by ID, as an organization's own archived item's do, but its name no longer resolves.
- **Permissions:** offering, revoking, accepting and declining are `org:template:publish` (owners and admins: the same people who decide what's published in their own catalog); reading what was offered, `org:template:read`. The owning organization must accept writes (`ORGANIZATION_SUSPENDED`), and so must the receiving one to accept.
- **Events** (`catalog-share.offered`, `.accepted`, `.declined`, `.revoked`, on `archeion.events`): an offer and a revocation are the owning organization's, an acceptance and a refusal the receiving one's, each with both organizations' IDs, so each sees its side in its audit log (Mnemon).
- **Storage:** `catalog_shares` (the item, its kind and name, both organizations and their names, status, who offered and who decided, when; unique per item and organization; a partial unique index on the receiving organization, kind and name where `accepted`), migration `CatalogShares`.
- **Telling them:** Kerykes tells the receiving organization's owners and admins of an offer (`catalog_share_offered`, from `catalog-share.offered`, while they hold `org:template:publish`), emailed, once per offer, naming only whether it's a template or a starter kit (another organization wrote the item's name), linking to the share's page in Atlas. Iris's scaffold choices list accepted shares' file templates and kits after the organization's own and before the platform's, with who shared each, leaving out names the organization has itself.
- **Not yet:** offering to every organization at once (a public listing), and a kit's dependencies shared along with it automatically.

## Archiving

An item is archived from Atlas (**Archive**, owners, admins and members, `org:template:write`, `POST …/archive`): no new versions, no changes, its name no longer resolved; its versions stay, so plans and tasks that pinned one keep working. Archiving is final.

## Storage

- **Postgres** (`archeion` database): templates and starter kits share `catalog_items` (organization, `kind` `template` | `starter_kit`, name unique per organization and kind, a template's type `resource` | `files`, the display fields from the latest version, status `active` | `archived`) and `catalog_versions` (item, `version` unique per item, status, the manifest and the parameter schema as `jsonb`, the file list, a kit's `dependencies` and their resolution as `jsonb`, the package's file ID, size and SHA-256, who published it and when; at most one draft per item, a partial unique index), `provisioning_plans` (everything above, `steps` and `composition` as `jsonb`, parameters as `jsonb`). Keyset pagination indexes on each list.
- **Loculus:** each version's package as one zip, an organization file written with Archeion's own token (`files:manage`); a render's output (`?as=zip`) as a file of the caller's project, written with the caller's token, which Hephaestus fetches. `PackageStore` is the port (Loculus behind it, a local directory in tests), so Archeion doesn't depend on Loculus's API in its services.
- A draft's package is replaced when the draft changes; a published one never changes. Archiving a template keeps its versions and packages (plans name them).

## API (`contracts/archeion.openapi.yaml`)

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
| `POST /validations` | checks a package or a manifest without keeping anything | `org:template:write` |
| `GET /v1/shared/templates`, `/v1/shared/starter-kits`, an item, its versions, one version | the shared catalog, read-only (The shared catalog) | any valid token |
| `POST …/templates/{templateId}/shares`, `…/starter-kits/{starterKitId}/shares`; `GET` them; `POST …/shares/{shareId}/revoke` | offering an item to another organization, its shares, revoking one (Sharing between organizations) | `org:template:publish` (reading: `org:template:read`) |
| `GET …/catalog-shares`, `…/{shareId}`, `…/{shareId}/versions`, `…/versions/{versionId}`; `POST …/{shareId}/accept`, `…/decline` | what other organizations offered this one, their versions, accepting and declining | `org:template:read`; deciding: `org:template:publish` |
| `POST /renders` | composes one version (`source`: a version ID, a draft included, or a ref) with parameters and returns what it makes with the files' contents, up to 5 MiB; `?as=zip` with `projectId` in the body instead keeps the output as one zip of that project's files in Loculus, uploaded with the caller's token, and returns `archive` (file ID, name, size, SHA-256) and the files without contents (only the files: a composition without any is `409 RENDER_FAILED`; Loculus's refusals passed on) (built) | `org:template:read`, and `file:write` in the project for a zip (checked by Loculus) |
| `POST /compositions` | resolves and checks: every node (version, checksum, merged parameters), the resources in order with their references, the files with sizes and checksums, `inputsSha256` and `outputSha256` (built) | `org:template:read`, or a platform token's `platform:read` (Hephaestus pinning scaffolds) |
| `POST /provisioning-plans`, `GET /provisioning-plans` (`?createdBy=me`), `GET …/{planId}` | make a plan (`Idempotency-Key`), list, read (built) | `org:template:read` |

**Permissions** (Krepis's table): `org:template:read` (every member), `org:template:write` (owner, admin, member), `org:template:publish` (owner, admin). Whether a person may apply a plan is decided by each owning service when Initium applies it, never by Archeion.

## Tenancy, health, operations

- Organizations from Polis, asked on every write with Archeion's own token (`libs/tenancy`, as Kriterion does): writes refused while an organization is suspended; plans will be refused for an archived project.
- Port **3020**, database `archeion`, package `@aether-os/archeion`, exchange `archeion.events`. `/health`: the database, RabbitMQ, Pistis, Loculus.
- Faber's `faber.yaml`, its Dockerfile written by `faber image`, the all-in-one image, Uptime Kuma, Dashy, `pnpm env:sync`, CI: as every NestJS service.
- Krepis's `RateLimitModule`, with named limits on renders, compositions and plans (they're the expensive routes).

## Iris and Atlas

- **Atlas** (owners and admins): the organization's catalog: templates and starter kits, their versions, publishing and deprecating, downloading a version's package; importing a package from its folder (built, 2026-12-27: checked, the item found by name or made, the version a draft or replacing the draft, published when asked, as `pnpm seed` does), or from a zip of it (built, 2026-12-27, unzipped in the browser); archiving an item, and offering it to other organizations, revoking, accepting and declining (built, 2026-12-27; Sharing between organizations).
- **Atlas** also gets **New project from a kit** (projects are created in Atlas; built: `../ui/atlas/CLAUDE.md`, Templates & kits): the kit's version, its parameters (a form from its JSON Schema's top-level properties: strings, numbers, booleans, enums; anything else as JSON), a new project or an existing one, the setup agent when the kit names none; then the plan (its steps in words, the files the setup task writes), applied through Initium with the service account and repository chosen there, its steps followed and a stopped one resumed. Built so far: the list of templates and kits, and a kit's versions; publishing, deprecating and importing packages stay with Archeion's API.
- **Iris:** the new-task form and task templates get a **scaffold** (a file template, its parameters, where it goes), and a task's page shows its scaffold and the files it wrote. Writing packages stays a developer's job for now: a package is files, edited in a repository and imported.

## Examples and the end-to-end check

Seeded into an organization (`pnpm seed` in `archeion/`, with an owner's or admin's token), kept in `archeion/examples/` and rendered by its unit tests (`libs/composition/src/examples.spec.ts`):

- `laravel-application` (built: a file template: `composer.json`, `README.md`, `.env.example`, the bootstrap, a service provider in the chosen namespace, a database queue's configuration when asked for (`when`), a model per entry of `models` (`each`), a logo (an asset)),
- `laravel-feature` (built: a file template for an existing Laravel application: a controller, service, repository, form request with rules from `fields`, route file and feature test (`when: /withTests`) for a feature's name, `refuse` on conflicts, `TODO`s for the agent),
- `setup-agent` (built: a resource template of one Agora agent that finishes a kit's setup: installs, builds, runs the checks and commits, in a sandbox with `restricted` network; `name`, `modelProvider` and `model` (required, no default), an optional `sandboxImage`; what a plan's `setupAgent` names in the onboarding),
- `project-agent` (built: a starter kit of three resource templates and no files: a skill for working through work items (`project-agent-skill`), the agent pinning it by name (`project-agent-agent`: name, purpose, instructions, model, with or without a sandbox) and, unless `startOnAssignedWork` is off, the automation starting it on work it's made responsible for (`project-agent-automation`); no default model, `modelProvider` and `model` are required, and Atlas offers Pylon's catalogue for them),
- `meeting-knowledge` (built, 2026-12-28; `../docs/synaxis.md`, step 2: a starter kit of two resource templates and no files: a meeting scribe agent (`meeting-knowledge-agent`: its instructions read the meeting and its whole final transcript with Hephaestus's `read_meeting` and `read_transcript`, search what's known, and propose each decision, fact, convention or lesson with `propose_knowledge` pointing at the meeting, what people said being untrusted) and a Kairos automation on `synaxis.transcript.finalized` starting it on the meeting (`meeting-knowledge-automation`, a concurrency key per meeting, and with `onlyMappedSpeakers` only for transcripts with a speaker mapped); `modelProvider` and `model` are required),
- `laravel-feature-task` (built: a resource template, Hephaestus's task template in the plan's project: "New feature in {{appName}}", its tasks asking for the feature and its details, each starting from `laravel-feature`'s files as its scaffold),
- `laravel-project` (built: a starter kit of `laravel-application`, written by its setup task, and `laravel-feature-task`, so the project starts with its skeleton and a task template for its features),
- `release-review` (built: a starter kit of five resource templates: an `agent` policy set denying reviewers the tools that change things (`release-review-policy`), a lead and a reviewer pinning its version (`release-review-agent`, twice with `with`), a council of them (`release-review-council`), a release checklist as a draft procedure in Episteme (`release-review-checklist`) and a workflow in the project, the reviewer's task then a person's approval (`release-review-workflow`); parameters `product`, `modelProvider`, `model`),
- `slidev-presentation` (built: a starter kit with files of its own and no dependencies: a Slidev app with `theme` (or any theme's package), title, author and slides as parameters),
- `nestjs-service` (a file template, following `engineering.md`'s layout),
- `technical-lead`, `backend-developer` (Agora agent templates), `software-team` (a Polis team template),
- `software-development-team` (a starter kit of the team, both agents and, optionally, `laravel-service`),
- `laravel-service` (a starter kit of the Laravel template and a project template).

The end-to-end check (`test/plans.e2e-spec.ts`): register the Laravel template from its folder, render it with parameters and check the files, compose it into `laravel-service` and `software-development-team`, make a plan, and check that it names every resolved version and checksum, that its steps are in order with their references, that its files' zip holds what was rendered, and that the same request again gives the same `inputsSha256`.

## Build order

1. **Contract and catalog** (built, 2026-12-25; `../archeion/CLAUDE.md`): `contracts/archeion.openapi.yaml` and `.asyncapi.yaml`; the service shell (as Kriterion's), Krepis's permissions, tenancy; templates and starter kits, versions, publishing and deprecating; packages in Loculus; events. Iris and Atlas don't change yet.
2. **Rendering and composition** (built, 2026-12-25): the package format's files on starter kits and `spec.files.entries` (`each`, `context`, `when`, checked against the root schema: the catalog's check refuses them until then), the Handlebars engine in a worker, parameters, conflict rules, renders (inline and as a zip in Loculus), composition; the `laravel-application`, `laravel-feature` and `slidev-presentation` examples and the seed. Renders kept as a zip in Loculus moved to step 3, which is what needs them.
3. **Scaffolds on tasks** (built, 2026-12-25): renders kept as a zip of the project's files in Loculus; Hephaestus's `scaffold` on tasks and task templates, pinned with its own token, rendered with the task's, unpacked and committed before the agent runs, the agent told; Iris's new-task form, template form and task page. Not yet: the whole flow against a running Aether-os (`e2e/`: a Laravel feature scaffolded into a repository, then a task on it).
4. **Provisioning plans and new projects from kits** (built, 2026-12-26): `spec.setup` on file templates and kits, agents' first versions in their create requests, plans (`libs/plans`), Hephaestus's scaffolds from compositions with resources and the plan's `inputsSha256`, Initium's plan applications (project, repository link, agents and their versions, the setup task; resumed from a stopped step), Atlas's **Templates & kits** and **New project from a kit**. Left then: automations in plans, Kerykes telling the person when an application stops, and publishing and importing packages in Atlas.
5. **More resource types** (begun, 2026-12-26: Kairos's automations, made in the plan's project after it; Kerykes tells whoever applied a plan when it stops, `plan_application_stopped`, linking to the plan's page; departments and teams were applied from step 4; **the shared catalog**, loaded from the examples, with Atlas's catalog, its kit pages and the onboarding's end offering its kits and Iris's scaffold choices its templates). Then (2026-12-26) Agora's skills (`agora` / `skill`, pinned by name through any-field references), the `project-agent` example, and **a kit chosen in the onboarding's project step**: Initium makes the project from a plan of a kit (`starterKit` on the step), and skips its own work automation when the kit makes one. Then (2026-12-27) **kits that write files in the onboarding**: the plan makes its own setup agent (`setupAgent`, the shared `setup-agent` template on the model the person chooses), Initium makes the setup task's service account (Pistis's, an organization `member`, with the person's token, taken over on a retry) and applies the plan with it, and the onboarding's model key comes before its project, so the setup task has a key. Then (2026-12-27) **new repositories**: Proxenos creates one on GitHub in an installation's organization (`../docs/git.md`, New repositories), Initium's plan applications take `newRepository` (a step creating it before the link step), and Atlas's plan page offers an existing repository, a new one or none; then the onboarding (a `github` step before the project, connecting the app from Atlas, and the kit's repository on the project step). Then (2026-12-27) **task and work templates** (`hephaestus` / `task-template`, `ergon` / `work-template`, in the plan's project, a retry taking over the person's template of that name; the `laravel-project` kit) and **importing, publishing and deprecating packages in Atlas**. Then (2026-12-27) **councils, workflows, policy sets and Episteme resources** (`agora` / `council`, `kairos` / `workflow`, `themis` / `policy-set`, `episteme` / `resource`; each versioned one made, its first version made and published, each recorded so a resume goes on from there; a policy set's version pinned by an agent version through `versionId`; the person applying as the knowledge's owner steward; the `release-review` kit). Then (2026-12-27) **organizations sharing kits with each other** (Sharing between organizations: offers another organization accepts, its versions composed by ID and its name resolved after the organization's own, a shared kit's dependencies in its owner's catalog; `catalog_shares`, the `catalog-share.*` events) and, in Atlas, **archiving** items, **sharing** them (offering, revoking, accepting and declining, the shared item's page with New project from this kit) and **importing zips**; then Kerykes telling the receiving organization of an offer and accepted shares among Iris's scaffold choices.

## Open questions

1. ~~**Sharing between organizations.**~~ **Built** (2026-12-27): offers an organization accepts (Sharing between organizations). Deprecating a version of the platform's shared catalog, and a public listing of an organization's kits, are still open.
2. **Unattended plans.** Applying a plan from Kairos (an automation making a project from a kit) needs a service account allowed to create what the plan creates and a Kairos step per service. Worth it once there's a case.
3. **Updating what a plan made.** A newer template version could produce a plan that changes existing resources (a new agent version, a changed team). Today a plan only creates. Diffing against what exists would need each owner's read API and a notion of "the resource this template made".
4. ~~**New repositories.**~~ **Built** (2026-12-27): Proxenos creates one in an organization the app is installed on (`administration: write`, `../docs/git.md`, New repositories), and a plan application can ask for it (`newRepository`). A personal account still needs the person to make it on GitHub. The onboarding offers it too (2026-12-27): a `github` step before the project, where Atlas connects the app, and the project step's kit with an existing repository or a new one.
5. **Blueprints.** Back in if a case needs more than a starter kit's order and parameters, such as describing how already-existing resources fit together.
6. **A scaffold without an agent.** A new project's base code is a task with an agent (it installs dependencies, checks and opens the pull request). A scaffold applied and pushed with no agent at all would be cheaper for kits that need nothing more; Hephaestus has no agentless task yet.
7. **Parameters from the repository.** A feature scaffold needs facts about the application (its namespace, its PHP version); for now the person or the template's defaults give them. Reading them from the repository (`composer.json`) when the task is created could come later.

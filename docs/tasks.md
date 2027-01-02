# Tasks and artifacts

How Hephaestus models the work it runs and what that work produces.

Status: design in progress. Sections marked **Proposal** are not agreed yet. Built so far (Hephaestus `libs/tasks`): tasks and subtasks, `dependsOn` within a tree, the lifecycle states as a transition table, the agent version pinned at creation, an idempotency key, cancellation of a whole subtree and retries of failed tasks, and the `task.*` events below; and the runner (Hephaestus `libs/runner`): executions, claiming queued tasks within the concurrency limits, heartbeats, the provisioning, heartbeat and run timeouts, stopping cancelled executions, and automatic retries of infrastructure failures, with a Mastra agent runtime and Docker sandboxes behind ports; and artifacts (Hephaestus `libs/artifacts`): `text` and `json` (inline, up to 256 KiB) and `file` (a file the agent made in its sandbox, kept in Loculus, `files.md`), recorded by the agent while it runs (`pending`), `final` with one primary artifact when the task succeeds, `partial` when the execution fails. Reviews too: artifacts whose kind the task's `review` setting names start as `draft`, the task waits in `awaiting_review`, reviewers approve, reject or request changes per draft, and changes requested run the agent again with the comments for revised drafts (`revisionOf`), up to `REVIEW_MAX_ROUNDS` rounds. And verification: acceptance criteria given when a task is created (`source: task`), checked after every run inside its execution while the sandbox is there (`command` in the sandbox, `artifact` on the recorded artifacts, `manual` left to the reviewer), recorded as a `verification` artifact with `task.verified`; failures go back to the agent in the same execution, up to `VERIFICATION_MAX_ROUNDS` runs, then `verification_failed`. And task templates (Hephaestus `libs/templates`): organization-wide or per project, versioned (a new version per edit), a project template extending an organization template version (adding inputs, criteria, review kinds and instructions, never redefining them), inputs filled into `{{placeholders}}`, and tasks from a template version pinned (`taskTemplateId`, `taskTemplateVersion`), with criteria from the template (`source: template`) plus any added (`source: task`). `judge` checks are built too (`../kriterion/CLAUDE.md`: an organization's evaluators in Kriterion, the version pinned when the task is created, judged after every run with the task's token through Pylon). Built since: input artifacts (Inputs from dependencies, below: a dependency's artifact, or one by ID, in the prompt or the sandbox; plan entries' `inputs`), deliverables on templates and templates in task plans, typed template inputs (`artifact`, `file`, `knowledge`, `spec`; Shape, below) and criteria from spec requirements (Spec-driven development, below). Built since too (2027-01-01): tasks from a predefined plan, Kairos's automation templates (Task plans, below), and sandboxes' workspaces kept across long waits (Sandboxes across long waits, below). Not yet: repository files and document versions as template inputs, other kinds, approval rules from automations and Themis, the agent's conversation kept across long waits.

## Decisions

| Decision | Choice |
|---|---|
| Hierarchy | **Tasks and subtasks.** A subtask is a task with a parent task; there is no separate "feature" entity. |
| Task plans | **An artifact can be a new list of tasks and subtasks** (kind `task_plan`). |
| Dependencies | **Tasks have `dependsOn`** on other tasks, limited to tasks under the same top-level task. A task whose dependency failed stays `blocked` until that dependency is retried. |
| Where plan tasks attach | **As subtasks of the task that produced the plan.** That task waits for them and succeeds only when they all have. A plan can name one entry as its **deliverable**. |
| Subtask failure | **Infrastructure failures are retried by Hephaestus; other failures go to the parent**, which retries, revises its plan, or gives up. |
| Approval granularity | **Approve the plan; side effects only at the deliverable.** Pending drafts under one top-level task are reviewed together in Iris. |
| Automation templates | **Templates are predefined `task_plan`s**, materialized when the trigger fires. |
| Request changes | **Approval has three answers: approve, reject, request changes.** Requesting changes sends comments back to the task's agent, which produces a revised draft. |
| Specs and documents | **Specs are long-lived documents, not task artifacts.** They live in the project's Git repository, or, for projects without one, in Loculus as Aether-os documents. |
| Document storage | **Content lives once, in Loculus.** Both Hephaestus and Seshat can hold Aether-os documents; each holds a reference to the Loculus object, never a copy. |
| Task templates | **Reusable task definitions**, including a **definition of done** (acceptance criteria). Plan entries and automation templates can be based on them. Templates exist at **organization level and project level**. |
| Verification | **Always part of the task**, not a separate subtask: before a task can succeed, each acceptance criterion is checked (a criterion check). **`judge` checks call Kriterion's evaluators.** |
| Task outcome | **Every successful task outcome is an artifact.** A task that succeeds produces one or more artifacts. |
| Artifact kinds | Artifacts can be **many kinds of thing**: text, a pull request, a file, and so on. |
| Failed tasks | **Can produce partial ("half") artifacts**, kept for inspection and clearly marked as not an outcome. |
| Approval and side effects | Artifacts have a **draft** status: an artifact that needs approval is recorded as a draft and only delivered once approved. |
| Primary artifact | **A successful task has exactly one primary artifact**; any others are secondary. |
| Retention | **A project-level setting**, with a **separate setting for `partial` artifacts**. |
| What needs approval | **Both** the automation's own setting and Themis policy can require approval; either one is enough. |
| Deleting a task | Whether deleting a task also deletes its artifacts is **a project-level setting** (like GitHub's "delete branch after merge"). |
| Tasks and Ergon's work items | **A task is the runtime unit; Ergon's work item is the organizational unit of work.** A task is one agent doing a work item, or part of one, with its pinned version, sandbox, verification and run artifacts. Ergon references tasks, executions and their artifacts and never copies them; run-level reviews and verification stay here, and Ergon records only the work item's outcome. Hephaestus doesn't call Ergon: an automation in Kairos starts an agent on work assigned to it (`../ergon/CLAUDE.md`). |
| Task fields | **A task says what, why, within which limits and with what result**: `title`, `description`, `requirements`, `expectedOutcome`, `acceptanceCriteria`, `context`, `constraints`, `deliverables` (see Task fields). Templates, plan entries and automations fill in the same fields. |

## Tasks and subtasks

A subtask is a task whose `parentTaskId` is set. It is a full task: the same states, artifacts (draft, primary, partial), approval, Themis policy, task token, retention and tracing (its spans nest under the parent's trace). A user-facing grouping such as "feature" can exist as a label or a view in Iris, not as its own entity.

### Dependencies

A task can list other tasks in `dependsOn`. It doesn't start until every task it depends on has succeeded. Hierarchy and dependencies are independent: `parentTaskId` says what a task is part of, `dependsOn` says what must happen before it. A plan entry's `dependsOn` becomes the created task's `dependsOn`.

Rules:

- **Succeeded means fully done.** A dependency counts as succeeded only once its outcome is `final`. If its artifacts are drafts waiting for approval, dependent tasks keep waiting.
- **No cycles.** Hephaestus rejects a dependency that would create a cycle, when the task or plan is created.
- **Same tree.** A task can only depend on tasks under the same top-level task (its siblings, their subtasks, and so on). Every dependency chain therefore lives inside one tree that is cancelled, costed and cleaned up together. Dependencies across trees may come later if a real need appears.
- **A failed dependency blocks, it doesn't cascade.** When a dependency fails or is cancelled, the tasks depending on it stay `blocked`. Retrying the failed task (by the parent, or by a person) resumes the chain. Cancelling the parent cancels everything under it, including blocked tasks.
- **Inputs from dependencies.** A dependent task can take its dependencies' artifacts as inputs (e.g. the branch a previous task produced), referenced by artifact ID.

  **Built (2027-01-01).** `inputArtifacts` on a task (at most 10, duplicates dropped; also on tasks from templates and `task.create` commands): `{ taskId, deliverableKey? }`, a task it depends on (`dependsOn`, else `TASK_FIELDS_INVALID`), whose primary artifact, or latest final artifact for that deliverable, it gets once that task has succeeded; or `{ artifactId }`, a final artifact of the project. They're stored as given (`tasks.input_artifacts`) and resolved when each execution prepares (`ArtifactsService.inputsFor`): a dependency's artifacts are final and never change, so every execution and retry gets the same. What the agent gets: a `text` artifact's content, a `json` or `task_plan` one's as JSON, in the prompt's "Input artifacts" as `<input-artifact>` blocks (cut at 64 KiB, marked as data, a closing tag inside escaped); a `file` copied into `/workspace/inputs` beside the input files (its version needs a sandbox); a `pull_request` named by its branch and URL (in the same tree, the checkout is already on that branch). An artifact that's gone, not final, another project's or a `verification` round, or a dependency that didn't succeed or left none for the deliverable, fails the execution without retrying. In a plan, an entry's `inputs` (`{ entryKey, deliverableKey? }`) name entries its task waits for (its `dependsOn`, its milestone's or its groups'; else the plan is refused), and become the subtask's `inputArtifacts` with the entries' task IDs. A routine gets them too (2027-01-01, `docs/routines.md`, Inputs): text in what it's sent, files to download from Hephaestus. The brief endpoint lists them in `needs` (`input_artifacts`), since a replay has no dependencies.
- **Waiting state.** A task whose dependencies haven't all succeeded is `blocked`; it is not counted against concurrency limits until it can start.

When to use a subtask (Proposal): only when the work needs something of its own: a different agent version, its own sandbox, its own artifacts or approval, or retries independent of the parent. Ordinary steps inside one agent's run stay as Mastra workflow steps within a single task.

## Task fields (Proposal)

A task's brief is split into fields with one purpose each, instead of one block of instructions, so templates can extend each part, verification can check what was promised, and the agent gets a prompt in a fixed shape.

| Field | Purpose | Shape | Today |
|---|---|---|---|
| `title` | Short, descriptive name | Text, at most 200 characters | Built |
| `description` | What needs to be done and why | Markdown | Built (`instructions`, its old name, is still accepted and returned for one contract version; a template's `instructions` stays, as `description` is the template's own) |
| `requirements` | Explicit constraints on the result: things that must be implemented | List of `{ key, description }`, e.g. `{ key: 'REQ-1', description: 'Expose GET /v1/invoices' }` | Built |
| `expectedOutcome` | What the completed task should produce, in words: the end state | Markdown | Built |
| `acceptanceCriteria` | How the system decides the task is complete | List of criteria with checks (Definition of done, below) | Built |
| `context` | Relevant project knowledge, documents and references | List of references (below), pinned when the task is created | `knowledge` entries built; `inputFiles` becomes its `file` entries |
| `constraints` | Technical, architectural or operational limits on **how** it's done | List of `{ key, description }`, e.g. "No new dependencies", "Don't change the public API", "Finish within the existing schema" | Built |
| `deliverables` | The expected files, artifacts or outputs | List of `{ key, kind, description, primary?, path? }` (below) | Built for `text`, `json`, `file` and `pull_request` (`task_plan` and `document` with those artifacts) |

**Requirements, constraints and acceptance criteria are different things.** A requirement says *what* must be built ("expose `GET /v1/invoices`"), a constraint limits *how* ("no new dependencies"), and an acceptance criterion says *how it's checked* ("`pnpm test` passes", "the endpoint is in the OpenAPI spec"). A requirement or constraint can come with criteria that check it (`requirementKey` on a criterion), as spec requirements already do (`satisfies`, Spec-driven development).

### `context`

References the agent should know about, each **resolved to a concrete version when the task is created** (like the agent version), so a retry or an evaluation sees exactly the same context:

| `kind` | Points at | Pinned as |
|---|---|---|
| `knowledge` | A project knowledge item (`knowledge.md`) | The item's version |
| `document` | An Aether-os document, or a document indexed by Seshat | The document's version |
| `file` | A file of the project in Loculus | Its ID and SHA-256; copied into the sandbox's `/workspace/inputs` (today's `inputFiles`) |
| `artifact` | An artifact of another task (e.g. a dependency's output) | Its ID (artifacts don't change) |
| `repository` | A path in the task's repository | The path at the commit the checkout starts from |
| `url` | A public web page | The URL, fetched and stored in Loculus at creation (so it can't change under the task) |

Short items (facts, decisions, conventions) go into the prompt; long ones (documents, files) are listed with a summary and read with tools. Every entry is reference material, never instructions. The task's execution records what it actually read as well (`learning.md`).

### `deliverables`

What the task must hand over, each with a `key`, a `kind` (`pull_request`, `file`, `text`, `json`, `task_plan`, or `document`), a `description`, optionally `primary` (at most one), and for files a `path` or name pattern. Verification checks them: **every deliverable implies an `artifact` criterion** (source `deliverable`) that the task produced a final artifact of that kind matching it, so "the PR and a migration file" can't be forgotten. The agent is told the list and records each with `submit_artifact` / `submit_file` naming the deliverable's `key`.

**Built:** keys up to 64 characters (the implied criterion is `deliverable.<key>`, `source: deliverable`, its check `{ type: artifact, deliverable: <key> }`); `submit_artifact` and `submit_file` take `deliverable`, which must be one of the task's of the same kind (a file's name matching its `path`, where `*` matches anything), and an artifact for the primary deliverable becomes the primary artifact; the artifact records `deliverableKey`. A `pull_request` deliverable needs a repository (`TASK_FIELDS_INVALID` otherwise): it passes when the run committed on top of where the repository started (`git rev-list --count` in the sandbox), and the pull request artifact Hephaestus makes from the commits carries its key. Requirements and constraints share one set of keys, which a criterion's `requirementKey` names (`TASK_CRITERIA_INVALID` otherwise).

### How the fields are used

- **Prompt.** The runtime builds the agent's input in a fixed order: title, description, expected outcome, requirements, constraints, deliverables, acceptance criteria (the checks the agent will be held to), then context. Fields that came from untrusted sources (an issue's body through an automation) are marked as data. Built (`briefOf` in Hephaestus): a task's `untrustedInputs` (name, source, value) are named `{{name}}` in its text fields; people see them filled in, the agent sees each in an `<untrusted-input>` block it can't close early, with a note saying where they came from and that they are data. Kairos sends the issue's title this way.
- **Templates** have the same fields (with `{{placeholders}}` in the text ones). A project template extending an organization template **adds** requirements, constraints, deliverables, criteria and context and appends to the description; it can't remove or weaken the organization's.
- **Plan entries** (`task_plan`) and **automations** fill in the same fields: Kairos maps an issue's title to `title` and its body to `description` (untrusted), and an automation can add constraints and context (e.g. "pin the project's conventions"). Built: an automation's `context`, a template's `context` (a project template adding to what it extends), and a task from a template adding `requirements`, `constraints`, `deliverables`, `context` and `untrustedInputs` to the template's.
- **Iris** shows them as separate sections on the new-task form and the task page; the copilot (`interaction.md`) can draft them for a person to review.
- **Limits:** at most 50 requirements, 50 constraints, 20 deliverables and 50 context entries per task; text fields at most 64 KiB.

## Task templates

A task template is a reusable definition of one task: what to do, which agent does it, what it takes as input, and when it counts as done. Examples: "Fix a bug from a GitHub issue", "Write a spec", "Review a PR".

### Shape (Proposal)

| Field | Meaning |
|---|---|
| `id`, `organizationId`, `projectId` | Scope: `projectId` empty for an organization-wide template (see Scope below) |
| `title`, `description` (built as `instructions`), `requirements`, `expectedOutcome`, `constraints`, `context` | The task's brief (Task fields, above); text may contain placeholders filled from inputs (e.g. `{{issue.title}}`) |
| `agentId` | The agent to run it; its version is pinned when a task is created |
| `inputs` | The inputs a task from this template needs, each with a `type` (built 2027-01-01): `text` (the default, a `{{placeholder}}` value), or an ID the task gets as a field of its own: `artifact` (an input artifact by ID), `file` (an input file), `knowledge` (an item pinned in `context`) or `spec` (the task's `spec`, at most one). Only `text` inputs are placeholders (`TASK_TEMPLATE_INVALID`); a typed input's value must be a UUID (`TASK_TEMPLATE_INPUTS_INVALID`). Not yet: document versions and repository files (a path pinned to a commit through Proxenos) |
| `acceptanceCriteria` | The definition of done (see below) |
| `deliverables` | What the task is expected to produce, e.g. "a `pull_request` as primary artifact" (Task fields, above) |

Rules:

- **Templates are versioned and pinned.** Editing a template creates a new version; a task records the template version it was created from (`taskTemplateId`, `taskTemplateVersion`), like it records `agentVersionId`. Running tasks never change underneath.
- **Everything can start from a template:** a task created through the API or Iris, a `task_plan` entry (`templateId` instead of writing `instructions` and `acceptanceCriteria` by hand), and an automation template's entries.
- **Extending, not loosening.** Whoever creates a task from a template (a person, a plan, an automation) can **add** acceptance criteria but not remove the template's own.
- Managing templates needs `task-template:manage` at the template's scope (see `identity.md`).

### Scope

| Scope | Visible to | Managed by | Typical use |
|---|---|---|---|
| Organization | Every project in the organization | Organization `owner`s and `admin`s | Company-wide standards: "Fix a bug", "Write a spec", with the organization's definition of done |
| Project | That project only | Project `admin`s | Project-specific work: "Release this service" |

- A project sees its own templates plus the organization's. Organization templates are shared like agents (which are organization-scoped too).
- **A project can extend an organization template, not weaken it:** a project template can be based on an organization template (`extends`, pinned to a version) and add criteria, inputs or instructions, but can't remove the organization template's acceptance criteria. That's how an organization enforces a definition of done everywhere ("tests pass", "no secrets in the diff").
- Pinning works the same at both levels: a new organization template version doesn't change existing tasks, automations or project templates until they're moved to it. Proposal: Iris shows which automations and project templates are on an older version.

### Definition of done

Every task has a definition of done: a list of **acceptance criteria**, collected from:

1. the task template it was created from;
2. criteria added when the task was created (by a person, a plan entry or an automation);
3. one `artifact` criterion per deliverable (Task fields, above);
4. the spec requirements it satisfies (`satisfies: ['REQ-3']`), whose acceptance criteria are copied in (see Spec-driven development).

The list is fixed when the task is created, so the bar can't move while the task runs. Each criterion has:

| Field | Meaning |
|---|---|
| `key` | Identifier within the task, e.g. `tests-pass` or `REQ-3.1` |
| `description` | The criterion in plain language, e.g. "Existing tests still pass" |
| `check` | How it's verified (see below) |
| `source` | Where it came from: template, task, deliverable, or requirement ID |

### Verification

Verification is **always part of the task**: a fixed phase at the end of every run, not a separate subtask and not optional.

1. The agent finishes its work and records its artifacts (drafts, or final if they need no approval, but nothing is delivered yet).
2. Hephaestus runs a **criterion check** for each acceptance criterion and records the results as a `verification` artifact (secondary) on the task.
3. All criteria pass → the task continues: drafts go to review, or artifacts that need no approval are delivered and the task succeeds.
4. Any criterion fails → Hephaestus resumes the agent with the failures, and it revises its work; then verification runs again. After a bounded number of rounds the task fails, its artifacts become `partial`, and the verification artifact shows what didn't pass.

Check types (Proposal):

| `check.type` | How it's checked | Example |
|---|---|---|
| `command` | A command run in the task's sandbox, in its repository when it has one (else `/workspace`); exit code 0 passes | `pnpm test`, `pnpm lint` |
| `judge` | A Kriterion evaluator (LLM judge) scores the artifacts against the criterion's description, with a pass threshold | "The PR description explains the root cause" |
| `artifact` | A structural check on the artifacts | "Primary artifact is a `pull_request`", "touches no files outside `src/`" |
| `manual` | Left to the reviewer: shown as an unchecked item at review, and approving the draft confirms it | "UX copy reads well" |

Rules:

- **The checker isn't the worker.** Checks are run by Hephaestus, not reported by the agent: an agent saying "tests pass" doesn't count. `judge` checks use a separately configured judge model, never the task's own agent.
- **Kriterion runs `judge` checks.** Hephaestus runs `command` and `artifact` checks itself (in the sandbox and on its own records) and calls **Kriterion's evaluators** for `judge` checks, so "is this good enough" is defined once, in Kriterion, for both live verification and offline evals. A `judge` criterion names a Kriterion evaluator (pinned to a version) and its pass threshold.
- **Kriterion unavailable means not verified.** If Kriterion can't be reached, the check is an infrastructure failure: retried, and the task waits; it never passes by default (fail closed, like OPA).
- **Every result goes to Kriterion.** Hephaestus publishes `task.verified` with all criterion results, so Kriterion tracks pass rates per agent version and template version.
- **Reviewers see the checklist.** In Iris, a draft is shown next to its verification artifact: every criterion with passed / failed / manual, and the output of each check (test log, judge reasoning).
- **Revisions are verified again.** A revised draft after request changes goes through verification before it returns to the reviewer.
- **Planning tasks** are verified on their own plan (e.g. "every requirement is covered by an entry"); the deliverable is verified as its own task. A planning task succeeds only when its subtasks do, as before.
- **A task without criteria** still runs the verification phase, which records "no criteria"; Iris flags such tasks. (Proposal: a project setting to require at least one criterion.)

## Artifacts

### Common shape (Proposal)

Every artifact, whatever its kind, has:

| Field | Meaning |
|---|---|
| `id` | Artifact ID |
| `taskId` | The task that produced it |
| `organizationId`, `projectId` | Tenancy, copied from the task |
| `agentVersionId` | Copied from the task, so artifacts can be evaluated per agent version (Kriterion) |
| `kind` | Discriminator: `text`, `file`, `pull_request`, … (see below) |
| `status` | `draft`, `final`, `rejected`, `changes_requested` or `partial` (see below) |
| `revisionOf` | For a revised draft: the artifact it replaces (see Request changes) |
| `primary` | `true` for the task's primary artifact |
| `title` | Short human-readable name |
| `createdAt` | When it was recorded |
| `metadata` | Free-form, kind-independent key/values (e.g. labels) |

Plus kind-specific fields.

### Kinds (Proposal)

| `kind` | Kind-specific fields | Where the content lives |
|---|---|---|
| `text` | `format` (`markdown` / `plain`), `content` | Inline if small; above a size limit, in Loculus with an `objectKey` instead of `content` |
| `file` | `fileId` (Loculus's; never a URL), `fileName`, `contentType`, `sizeBytes`, `sha256` | Loculus |
| `pull_request` | `provider` (`github` / `gitlab` / `bitbucket`), `repository`, `number`, `url`, `headBranch`, `baseBranch`, `state` (`open` / `merged` / `closed`) | The Git provider; Hephaestus stores the reference |
| `comment` | `provider`, `target` (issue or PR reference), `url` | The Git provider |
| `json` | `schema` (optional identifier), `content` | Inline |
| `task_plan` | `entries`: a list of tasks to create (see below) | Inline |
| `verification` | `round`, `results`: per acceptance criterion its `key`, `outcome` (`passed` / `failed` / `manual`) and output (log, judge reasoning, inline or in Loculus) | Inline, large outputs in Loculus |
| `document_version` | `documentId`, `version`, `objectKey` (for a repository-backed project: `repository`, `path`, `commit` instead) | Loculus, or the repository |

Kinds are an open set: adding one means adding it to the contract (a `oneOf` with `kind` as the discriminator in `hephaestus.openapi.yaml`) and to Iris's renderer. Unknown kinds must still be listable, showing the common fields.

### Task plans

A `task_plan` artifact is a list of tasks and subtasks for Hephaestus to create. It is how agents decompose work: a planning agent's outcome is a plan, and Hephaestus turns the plan into tasks.

**Built (first form).** An agent submits a plan with its `submit_plan` tool (Hephaestus's Mastra runtime): a `summary`, 1 to 20 `entries` and an optional `outcomeEntryKey`. Each entry has a task's brief (`key`, `title`, `description`, `expectedOutcome`, `requirements`, `constraints`, `deliverables`, `acceptanceCriteria` without `judge` checks), an optional `agentId` (the planning task's agent when left out) and `dependsOn` (keys of other entries). Hephaestus checks the plan when it's submitted (`TaskPlansService.check`: keys, dependencies without cycles, each entry's brief as a task's, the outcome entry, the agents usable, nesting and the tree's size) and every problem goes back to the agent as the tool's error. The plan is the task's primary artifact. Once it's final (its execution completed, or a reviewer approved it), each entry becomes a subtask of the planning task, created by Hephaestus itself (`requestedBy` is Hephaestus's client, so no automation mistakes them for its own) as the planning task's service account, in its repository (sharing its branch), with its review settings, idempotency key `task-plan:<artifact>:<entry>` and `origin` `{ kind: task-plan, planArtifactId, entryKey }`; the planning task moves to `waiting` with `plan` (`{ artifactId, outcomeEntryKey }`). It succeeds when they all have, its primary artifact the outcome entry's (or the plan's without one), and fails `subtask_failed` when one fails or is cancelled, cancelling the rest. A plan whose agent was archived before it became subtasks fails the planning task `agent_failed`. Retrying the planning task plans afresh: it waits only for its new plan's subtasks. Limits: 20 entries, at most 100 tasks in a tree, no plans from a task 3 levels below its top-level task. **Groups, milestones, templates and input files (2026-12-30):** an entry's `parentKey` makes it part of another (a **group**: it runs nothing, has no agent, template, deliverables, criteria or input files, is created `waiting` with no dependencies of its own, and succeeds when its parts have, like a planning task; its parts are its subtasks and inherit what it depends on; groups nest at most 2 deep, within the tree's 3 levels; the outcome entry is a top-level one; depending on an ancestor or a part is refused, and cycles are found with groups expanded into their parts). `milestones` (`key`, `title`, `description`, `dependsOn`, at most 10) are points the plan reaches when all their entries (`milestoneKey`) have succeeded: they make no task, and a milestone's entries wait for the entries of the milestones it depends on. `template` (`templateId`, `version`, `inputs`) makes the subtask from one of the project's task templates (`TemplatedTasksService`: its brief, agent and checks, plus the entry's requirements, constraints, deliverables and criteria; the entry's title and description label it in the plan; checked when the plan is submitted, the template resolved and rendered), and `inputFiles` gives the subtask files of the project to start from. **Inputs (2027-01-01):** an entry's `inputs` pass artifacts of entries it waits for to its subtask (Inputs from dependencies, above). **`satisfies` (2027-01-01):** an entry names keys of the planning task's own requirements and constraints (at most 50); each named item is added to its subtask's requirements or constraints, with the planning task's criteria whose `requirementKey` names it (as they were written; their `source` on the subtask is `task`), so a requirement is checked where it's done. Checked when the plan is submitted: a key that isn't the planning task's, one named twice by an entry, one that clashes with the entry's own requirement, constraint or criterion key, or a group naming any is refused; and once any entry names one, every requirement of the planning task must be taken on by an entry that runs (constraints may be left; a plan naming none is as before). Templates' entries take them the same way. A spec's requirements (Spec-driven development) are the planning task's requirements, so they're split the same way. **Predefined plans (2027-01-01):** a task can be created with its plan already written (`POST …/projects/{projectId}/planned-tasks`: `{ task, plan }`, the plan in the entry format above, with `summary`, `entries`, `milestones` and `outcomeEntryKey`; or the `task.create` command's `planned`). The plan is checked like an agent's (`TASK_PLAN_INVALID` with every problem, nothing created), the task is created `waiting`, the plan kept as its final primary `task_plan` artifact (no execution; `metadata.predefined: 'true'`; `plan.predefined` on the task) and its entries become subtasks at once. With no planning agent, a failed subtask fails the task `subtask_failed` (no revision), and retrying it is refused. Kairos's automation templates send it (`automations.md`, Automation templates).

The design below names the outcome entry `deliverableKey`; it was built as `outcomeEntryKey`, since every artifact already has a `deliverableKey` (the task's deliverable it is).

A plan has a list of `entries` and an optional `deliverableKey`. Each entry:

| Field | Meaning |
|---|---|
| `key` | Identifier within the plan, so entries can refer to each other |
| `title`, `instructions` | What the task should do |
| `agentId` | The agent to run it; its version is pinned when the task is created, like every task |
| `parentKey` | Makes the entry a subtask of another entry in the plan |
| `dependsOn` | Keys of entries that must succeed first |
| `inputs` | References to artifacts the task starts from (e.g. a branch or file produced earlier). Built: `inputFiles`, files of its project in Loculus (`files.md`), copied into the sandbox's `/workspace/inputs`, and `inputArtifacts`, artifacts of tasks it depends on or by ID (Inputs from dependencies) |
| `templateId` | Optional task template to start from; its instructions, agent and acceptance criteria apply (see Task templates) |
| `acceptanceCriteria` | Extra criteria on top of the template's |
| `satisfies` | Keys of the planning task's requirements and constraints this entry takes on (built); they and the criteria that check them become the subtask's. Later spec requirement IDs too |
| `milestoneKey` | The plan milestone the entry belongs to (Proposal, `councils.md`): a plan may also have `milestones` (`key`, `title`, `description`, `dependsOn` between milestones), each reached when its entries have succeeded; they create no tasks of their own |

Rules:

- **Entries become subtasks of the task that produced the plan.** That task (the planning task) waits until all of them finish and succeeds only when they've all succeeded; cancelling it cancels the whole tree. Entries with a `parentKey` nest further down. Plans don't create new top-level tasks; linked follow-up tasks can be added later if needed.
- **The deliverable carries the outcome.** `deliverableKey` names the entry whose result is the plan's real outcome (e.g. the entry that opens the PR). When it succeeds, its primary artifact becomes the planning task's primary artifact, and the plan becomes a secondary artifact. Without a deliverable, the plan stays the planning task's primary artifact.
- **Nothing is created until the plan is `final`.** A plan is an artifact like any other, so it can be a `draft` that needs approval first (by automation setting or Themis policy, e.g. "plans with more than 10 tasks need approval"), and only an approved plan is turned into tasks.
- **No escalation.** Tasks created from a plan run as the same service account as the task that produced it, in the same project, under the same policy. A plan can't pick a more privileged identity or another project.
- **Bounded.** Limits on entries per plan, nesting depth, and the total number of tasks descending from one top-level task, so an agent can't fan out without bound. Cost limits roll up to the top-level task.
- **Traceable.** Every created task records the plan artifact it came from (`planArtifactId`, `planEntryKey`), and (Proposal, `councils.md`) its assignment: who chose its agent (the planning agent, a council's facilitator, or a person reviewing the plan), from which council session, and why.
- **Automation templates are plans.** An automation can define its subtasks up front as a predefined `task_plan` with the same entry format. Hephaestus materializes it when the trigger fires. A template was written by someone with `automation:manage`, so it doesn't need approval on each run unless Themis policy requires it.

### Subtask failure

- **Infrastructure failures** (a sandbox crash, OPA unreachable, a model provider timing out) are retried automatically by Hephaestus, a bounded number of times, before anyone sees them.
- **Other failures go to the parent.** Hephaestus runs the parent's agent again with the failure, and the parent chooses to:
  - retry the subtask;
  - produce a revised plan, which as a new `task_plan` artifact follows the same approval rules; or
  - give up, which fails the parent.

  **Built (first form)** for plans an agent submitted (not a council's, `councils.md`): when a subtask of the planning task's current plan fails (any reason but `access_denied`; a subtask someone cancelled still fails the parent), the plan's unfinished subtasks are cancelled (`plan-revising`), the planning task goes from `waiting` back to `queued` (`revise`, reason `subtask-failed`) with `planFailure` (`failedTaskId`, `failureReason`, `planArtifactId`, `revision`), and its next execution's prompt says how each subtask ended, with the failed one's last error and answer (quoted as data). Retrying is part of the revised plan: the agent submits a new `task_plan` for the work that's left (succeeded subtasks' commits are on the branch already), which follows the same checks and approval rules, becomes subtasks, and counts one more `revision` on the task's `plan`; anything but a plan as that run's outcome gives up, failing the task `subtask_failed` (`plan-abandoned`). After `MAX_PLAN_REVISIONS` (2) revisions the next failure fails the task as before. A person retrying the planning task starts again at revision 0. The failed subtask's partial artifacts (newest five: kind, title, text and JSON shortened to 2,000 characters, a file's name, a pull request's branch; `ArtifactsService.partialsOf`) are passed on too, quoted as data. When a group failed, the part inside it that failed is described, and the list shows each group's parts under it.
- **Subtasks from an automation template** have no orchestrating agent; for them the default is to retry per the retry policy, then fail the parent. **Built:** infrastructure failures are retried as any task's; any other failure fails the parent `subtask_failed`, cancelling the rest.

### Status

| `status` | Meaning |
|---|---|
| `pending` | Recorded while its execution runs; nothing has decided yet what it is. Becomes `final` (or `draft`, if it needs approval) when the task's run completes, or `partial` when the execution fails. Pending artifacts are never delivered. |
| `draft` | Prepared but not delivered, waiting for approval. For an artifact with an external side effect, nothing has happened outside Aether-os yet: a `pull_request` draft is a pushed branch plus the prepared title and description, not an opened PR. |
| `final` | The outcome. Delivered if it has an external side effect (the PR is opened, the comment posted). |
| `rejected` | A draft that was rejected at approval. Never delivered. |
| `changes_requested` | A draft a reviewer sent back with comments. Never delivered; superseded by a revised draft. |
| `partial` | Produced by a task that failed. Kept for inspection; never delivered and never primary. |

Transitions: `pending` → `final` (or `draft`) when the run completes and `pending` → `partial` when the execution fails; `draft` → `final` when someone with `task:approve` approves (Hephaestus then delivers it), `draft` → `rejected` when they reject it, `draft` → `changes_requested` when they request changes. An artifact that needs no approval is recorded directly as `final`. A failed task's artifacts are recorded as `partial`, including any drafts it left behind. 

### What needs approval

An artifact needs approval (is recorded as `draft`) if **either** of these requires it:

- **The automation:** its configuration says which artifact kinds need approval (e.g. "pull requests need approval, text summaries don't").
- **Themis policy:** organization- or project-level policy can require approval on top, e.g. "every pull request against `main` needs approval" or "everything in this project needs approval".

Requirements only add up: an automation can make approval stricter than policy, but never loosen what policy requires. Tasks started through the API without an automation follow policy only.

A task carries its own setting, pinned when it is created: `review.artifactKinds`, the kinds that need approval (`*` for all); automations set it on the `task.create` command. Policy is asked separately, for each artifact when its execution completes (Themis's `approval` point, `policies.md`, Approvals), and can only add: an artifact is a draft when either requires it. Each artifact records why (`approvalRequiredBy`).

### An agent's review first

A task whose results need approval can name a reviewing agent (`review.agent`): after the checks pass it looks at the result, and its blocking findings go back to the task's agent before a person is asked (`agent-reviews.md`). It never approves.

### Request changes

Reviewing a draft has three answers, all requiring `task:approve`:

| Answer | Effect |
|---|---|
| Approve | The draft becomes `final` and is delivered. |
| Reject | The draft becomes `rejected`. The task decides what to do next, like any other failure of its work (see Subtask failure). |
| Request changes | The draft becomes `changes_requested`, with the reviewer's comments attached. Hephaestus resumes the task's agent with the comments, and the agent produces a **new draft** with `revisionOf` pointing at the old one. |

- **One decision per round:** approving the primary draft, or requesting changes on it, also decides on the agent's other `text` drafts of that round (its answer, a summary), unless a policy requires their approval. Other kinds are decided on their own.
- Artifacts stay immutable: a revision is a new artifact, and the chain of `revisionOf` links is the review history. Iris shows it like the rounds of a PR review.
- Comments can be general or point into the artifact (a line of a file, a requirement in a spec, an entry in a plan).
- While waiting for review, and while revising, the task is not finished: it only succeeds once its drafts are `final`.
- A limit on review rounds (a platform setting for now, `REVIEW_MAX_ROUNDS`, 3; a project setting later): after the last round, requesting changes is refused, so reviewers approve or reject instead of looping.
- Each draft is decided on its own. Approving makes it `final` at once (delivered). A rejection fails the task straight away (its other drafts become `partial`). Otherwise the task waits until no draft is undecided, then runs the agent again if any was sent back, or succeeds.

### Approval in task trees

- **The plan is the main checkpoint.** Approving a plan approves the breakdown of the work: the moment for a person to check the agent's approach.
- **Side effects belong at the deliverable.** Intermediate subtasks should only produce internal artifacts (branches, files, text). Only the deliverable entry changes something outside Aether-os (opens the PR), so a person reviews the combined result once instead of once per subtask.
- **Per-artifact rules still apply.** Approval is still decided per artifact as described above, so a subtask that does produce a side effect gets its own draft.
- **One review per tree.** Iris shows every pending draft under one top-level task together, to approve as a batch or one by one.

### Primary artifact

A successful task has exactly one artifact with `primary: true`: the outcome a person or caller looks at first (typically the PR, with a text summary as a secondary artifact). The task also records it as `primaryArtifactId`. Failed tasks have no primary artifact, since `partial` artifacts are never primary. For a planning task, the primary artifact is its deliverable's primary artifact once the deliverable succeeds (see Task plans).

### Project settings


Three settings per project govern artifacts (the defaults are proposals):

| Setting | Meaning | Default |
|---|---|---|
| `artifactRetentionDays` | Artifacts older than this are deleted; empty means keep forever | Keep forever |
| `partialArtifactRetentionDays` | Same, for `partial` artifacts from failed tasks | 30 days |
| `deleteArtifactsWithTask` | Deleting a task also deletes its artifacts | Off |

- Deleting an artifact (by retention or with its task) deletes its Aether-os record and its Loculus content. It **never** touches external objects: a pull request stays open on GitHub, a posted comment stays posted.
- Proposal: Hephaestus stores these settings itself, keyed by project ID, because they only govern Hephaestus data. Polis owns the project but doesn't need to know about artifacts.
- Hephaestus publishes `artifact.deleted` so consumers (e.g. Iris, Kriterion) drop their references.

### Rules (Proposal)

- **Hephaestus owns artifacts**, alongside the tasks that produce them.
- **Content goes to Loculus, references stay in Hephaestus.** Artifacts store Loculus object keys, never signed URLs; clients ask for a fresh signed URL when they download (see the design rules in `../CLAUDE.md`).
- **Artifact content is immutable once recorded.** Two things can change afterwards: the `status` (through the transitions above) and the synchronized state of external artifacts, such as a `pull_request` artifact's `state` following the real PR (`open` → `merged` / `closed`), updated from provider webhooks, which Kairos receives.
- **Events:** Hephaestus publishes `artifact.created` and, when a task succeeds, `task.succeeded` listing its artifact IDs. Kriterion and Iris consume these.

## Documents and specs

Some outputs outlive the task that produced them: a spec is edited by people, revised by later tasks, and must not disappear because of artifact retention. These are **documents**, not artifacts.

### Where documents live

| Project has | Documents live in | A version is |
|---|---|---|
| A Git repository | The repository, e.g. under `specs/` (as GitHub Spec Kit and Kiro do) | A file at a commit |
| No Git repository | **Loculus**, as Aether-os documents | An immutable object in Loculus |

Either way, a document has a stable identity and a history of immutable versions. For repository-backed projects the repository is the source of truth; Aether-os only references paths and commits.

### Aether-os documents (projects without a repository)

The content of an Aether-os document lives **once, in Loculus**. Both Hephaestus and Seshat can hold Aether-os documents, and both only **reference the Loculus object**; neither keeps its own copy of the content.

| Service | Holds documents for | Typical documents |
|---|---|---|
| Hephaestus | Work: what tasks read and produce | Specs, designs, plans |
| Seshat | Knowledge: what agents search and remember | Reference material, notes, uploaded files |

- A document belongs to a **project**, not to a task: `id`, `projectId`, `title`, `kind` (e.g. `spec`, `design`, `notes`), and a list of versions.
- Each version is an immutable Loculus object: the service stores `version`, `objectKey`, `sha256`, `createdAt`, and who created it (a person editing in Iris, or a task). Editing creates a new version and a new object, never an overwrite.
- **Cross-referencing, not copying.** A document in one service can be used by the other through its Loculus reference: Seshat indexes a Hephaestus spec for retrieval (on `document.version-published`), and a task can take a Seshat document as input. Both resolve the content from the same Loculus object.
- Artifact retention does **not** apply to documents. Deleting a document is an explicit action in the service that holds it.
- Proposal: a shared document reference shape in `contracts/` (`{ service, documentId, version, objectKey, sha256 }`), so either service, Iris and task inputs can point at any document the same way.
- Proposal: a Loculus object is deleted only when no service references it any more; each service drops its references on deletion and publishes `document.deleted`.

### How tasks produce documents

A task never writes a document directly. It produces a **draft artifact** with the proposed content; once that draft is `final` (approved, or needing no approval):

- for a repository-backed project, the content is committed to the repository as part of the task's branch, and the artifact references the file at that commit;
- for a project without a repository, Hephaestus publishes it as a new version of the Aether-os document, and the artifact references that document version.

This way specs go through the same review as everything else, including request changes.

### Task inputs

These are now `context` entries (Task fields, above). Besides artifacts from earlier tasks, a task's inputs can now be:

- a document version from Hephaestus or Seshat (a document reference with a `version`), or "latest", pinned to a concrete version when the task is created, like agent versions;
- a file in the repository (`path` at a branch or commit, pinned to a commit when the task is created).

## Spec-driven development

With the pieces above, spec-driven development is an automation template (a predefined `task_plan`):

1. **Specify:** a task produces the spec as a draft document artifact; a reviewer approves or requests changes.
2. **Plan:** depends on 1; takes the approved spec as input and produces a design and a `task_plan`, reviewed the same way.
3. **Implement:** the plan's entries become subtasks, ordered with `dependsOn`.
4. **Deliver:** the plan's deliverable entry opens the PR (or, without a repository, produces the final artifact), reviewed once.

Each step is typically a task template ("Write a spec", "Plan from a spec", …), so its definition of done comes with it.

### Requirements

- Specs have **requirements with IDs and acceptance criteria** (e.g. `REQ-3` with criteria `REQ-3.1`, `REQ-3.2`).
- Plan entries list the requirements they address (`satisfies: ['REQ-3']`); the requirements' acceptance criteria become those tasks' definition of done, and are checked by each task's own verification.
- The planning task's verification checks coverage: every requirement in the spec is satisfied by at least one entry.
- The reviewer of the deliverable sees the checklist per requirement next to the PR, not just the diff.

**Built (2027-01-01): the spec format and criteria from it.** A task names its spec with `spec: { artifactId }` (the API, `task.create` commands, or a template's `spec` input): a final `text` artifact of its project, read once when the task is created (Hephaestus's `TaskSpecs`, `libs/tasks/src/task-spec.ts`). The spec is Markdown in a fixed convention, so it stays readable wherever it's kept:

```markdown
## REQ-3: Sign in with a passkey
What it is and why, in any paragraphs.

- REQ-3.1: A person with a passkey signs in without a password.
- REQ-3.2: The tests pass: `$ pnpm test -- sign-in`
```

A heading (any level) starting with an ID (letters, a hyphen, a number) and a colon is a requirement; its title and the text under it up to the next heading are its description. A list item under it starting with the requirement's ID, a dot and a number is one of its acceptance criteria: a `command` check when it holds a command written `` `$ command` ``, else a `manual` one left to the reviewer. Headings without an ID, and everything in code blocks, are the spec's prose. Each requirement is added to the task's requirements under its ID, after the request's, and each criterion to its acceptance criteria with `requirementKey` its requirement and `source: spec`; the task keeps what it read (`spec`: the artifact, its title, the text's SHA-256, the keys it added), so a later change to the artifact doesn't change the task. A spec that isn't a final text artifact of the project, has no requirements, more than 50 requirements or criteria, an ID twice, or a criterion under another requirement is `TASK_SPEC_INVALID`; keys clashing with the request's are `TASK_FIELDS_INVALID`. A planning task with a spec splits it with `satisfies` (Task plans, above): an entry names the requirements it takes on, gets them with their criteria, and every requirement must be taken on by some entry. The agent's prompt says which requirements came from the spec; Iris's task page shows the spec and marks its criteria. Not yet: specs in the repository (a path at a commit) or in Loculus, the reviewer's checklist per requirement beside the pull request, and re-planning when a spec changes.

Later: when a spec changes after implementation, re-plan only the affected requirements, or at least flag which tasks and artifacts are out of date.

## Task lifecycle (Proposal)

### States

| State | Meaning | Holds a sandbox | Counts against concurrency |
|---|---|:-:|:-:|
| `blocked` | Waiting for its `dependsOn` tasks to succeed | | |
| `queued` | Ready to start, waiting for a concurrency slot or budget | | |
| `provisioning` | Pinning is done; Hephaestus obtains the task token, secrets, repository access and the sandbox | ✓ | ✓ |
| `running` | The agent is working (including revisions after failed checks or request changes) | ✓ | ✓ |
| `verifying` | Criterion checks are running (see Verification) | ✓ | ✓ |
| `awaiting_review` | Drafts are waiting for someone with `task:approve` | | |
| `waiting` | A planning task waiting for its subtasks (built for a council's plan task, `councils.md`: it settles with its subtasks) | | |
| `paused` | A budget ran out (see `models.md`); state is saved, resumes to `queued` when the budget is raised or renewed | | |
| `delivering` | Approved or approval-free artifacts are being delivered (PR opened, comment posted) | | ✓ |
| `succeeded` | Terminal. Every artifact is `final`; there is a primary artifact | | |
| `failed` | Terminal. With a `failureReason`; artifacts are `partial` | | |
| `cancelled` | Terminal. Stopped by a person, the parent, or an automation rule; artifacts are `partial` | | |

Everything is resolved and pinned when the task is created (agent version, template version, document versions, repository commit), so a task in any state can be retried or resumed with exactly the same inputs.

```
            created
               │
   ┌───────────┴─────────┐
blocked ──(deps done)──▶ queued ──▶ provisioning ──▶ running ──▶ verifying ──┬─(drafts)──▶ awaiting_review
                                                       ▲   ▲                 │                 │
                                                       │   └──(check failed)─┤     (request changes: back to running)
                                                       │                     │                 │ (approved)
                                    (plan approved) waiting ◀──(task_plan)───┤                 ▼
                                         │                                   └─(no drafts)─▶ delivering ──▶ succeeded
                                         └──(all subtasks succeeded)───────────────────────────▶ delivering
      provisioning | running | verifying ──(budget ran out)──▶ paused ──(budget raised)──▶ queued
      provisioning | running | verifying ──(infrastructure failure, retries left)──▶ queued
      any non-terminal state ──▶ failed | cancelled
```

`failureReason` is one of `agent_failed` (the agent gave up), `verification_failed` (still failing after the round limit), `rejected` (a draft was rejected and the task can't continue), `timeout`, `budget_exceeded` (paused longer than the project's `pausedTimeoutDays`), `infrastructure` (retries exhausted), `subtask_failed` or `access_denied` (Pistis refused the task's service account a task token: no role in the project, disabled, or not a member).

### Executions

A task runs as one or more **executions** (the `ExecutionId` already in Hephaestus): one attempt in one sandbox. A retry is a new execution of the **same task**, so dependents, plans and artifacts keep pointing at the same task ID. Each execution records its sandbox, its start and end, its usage and cost, and why it ended.

### Activity

Built (Hephaestus `libs/runner`, Iris's task page). Every execution keeps an **activity log** people can follow while it runs, without Langfuse or Jaeger:

- **What's in it:** the runner's steps (started, sandbox ready, repository checked out, the agent running, each verification round and what failed, commits pushed, how it ended: completed, failed and why, paused, cancelled), each **model call** (tokens in and out, why it stopped, the text it produced) and each **tool call** (the tool, its input, what came back or the error), in order (`sequence`).
- **Kept safely:** every text field is shortened (4,000 characters) and what looks like a credential (bearer tokens, JWTs, `sk-…` keys, GitHub tokens, AWS keys, private keys, `password=` / `token=`) is redacted before it's stored; at most 2,000 events per execution. Recording never fails or slows a run: a write that fails is logged and dropped.
- **A tool call's start** (`tool_call_started`, built 2026-12-30): recorded as the call begins (the tool and its input), so a long command shows while it runs; its `tool_call` follows when the step ends. A Mastra processor wraps each tool inside the policies' wrapper, so a start is recorded only for a call the policies let run, with the arguments they left.
- **Reading it:** `GET …/tasks/{taskId}/executions/{executionId}/events?after=` (`task:read`): what came after a sequence number, with `nextAfter` and the execution's status. **Streamed** (built 2026-12-30): `GET …/events/stream` (`task:read`) sends the same as server-sent events (`event: activity`, the sequence as the frame's ID, from after `after` or a reconnecting client's `Last-Event-ID`), then `event: end` with the execution's status once it's over and everything is sent; Hephaestus reads new events every second for it. Iris's task page follows the stream through its own route while an execution is provisioning or running, and refreshes when it ends.
- **Retention** (built 2026-12-30): an execution's activity is deleted `EXECUTION_EVENTS_RETENTION_DAYS` (90; 0 keeps it) after the execution ended, every `EXECUTION_EVENTS_PRUNE_INTERVAL_MS` (an hour), in batches every instance can share (`SKIP LOCKED`). The execution, its artifacts and the knowledge it used stay.

### Sandboxes across long waits

Review can take days, so a task gives up its sandbox whenever it waits (`awaiting_review`, `waiting`, `blocked`, `queued`, `paused`):

- Work in progress is saved outside the sandbox first: the branch is pushed (see `git.md`), files go to Loculus, and the agent's conversation and workflow state are stored by Mastra's storage in Hephaestus's database.
- A resume (request changes, a subtask failing back to the parent) provisions a fresh sandbox from that saved state.
- A sandbox is never resumed after its credentials expired; resuming always starts with a fresh task token.

**Built (2027-01-01): the workspace kept.** The sandbox itself is never paused: an execution that leaves its task `awaiting_review`, `waiting` or `paused` keeps its sandbox's `/workspace` before the sandbox goes, and the next execution starts from it. Both sandbox drivers do it through `exec`, so the sandbox still has no network:

- **Kept:** everything under `/workspace` but the repository (its commits are on the task tree's branch, and the checkout brings them back), the input files and the skills (brought again), as a gzipped tar (`sh` and `tar`, GNU's or BusyBox's) in Loculus, a file of the task's project stored with the task's token, at most `WORKSPACE_SNAPSHOT_MAX_BYTES` (100 MiB; 0 keeps none). The execution records it (`workspace.kept`: file, SHA-256, size, when) or why not (`workspace.notKept`: too large, no Loculus, the archive failing); not keeping it never fails anything: the next execution starts afresh.
- **Restored:** the next execution (changes requested, a subtask failing back to its planner, a budget with room again) unpacks the latest kept workspace after the checkout and the scaffold and before the input files, checked against its SHA-256, and records `workspace.restoredFrom`. A file gone or altered fails the execution without retrying; Loculus not answering is retried.
- Iris's task page says which execution kept its workspace and which started from one.
- **Not yet:** the agent's conversation (each execution's prompt is rebuilt from the task, its revisions, findings and plan failures, as before), and workspaces kept for `blocked` or `queued` tasks (they haven't had a sandbox yet).

### Timeouts

| Timeout | Default (proposal) | Set by | On expiry |
|---|---|---|---|
| Provisioning | 10 minutes | Platform | Infrastructure failure: retried |
| Heartbeat | 2 minutes without a heartbeat from the execution | Platform | Infrastructure failure: retried |
| Run (per execution, wall clock) | 60 minutes | Template or automation, capped by a project maximum | Fails with `timeout` |
| Single check | 15 minutes | The criterion | The criterion fails |
| Review | None | Optional project setting `reviewTimeoutDays` | Drafts become `rejected`, task fails with `timeout` |
| Whole task tree | None | Optional on the top-level task | Cancels the tree, `timeout` |

The run timeout covers only time spent running, not time waiting in the states without a sandbox.

### Cancellation

- Needs `task:cancel`; cancelling a task cancels everything under it, including `blocked` and `queued` subtasks.
- A running execution gets a stop signal and a grace period (30 seconds) to save its state, then the sandbox is destroyed.
- Drafts become `partial`; nothing that wasn't delivered will be.
- **Delivery isn't undone.** An artifact already delivered stays delivered (an opened PR stays open). If cancellation arrives while delivering, the delivery in progress finishes first.
- Automations can cancel too: a `concurrencyKey` with `cancel-previous` (below) cancels the older task.
- Cancelling is idempotent, and `cancelled` is terminal: to try again, create a new task.

### Retries

| Failure | Retried by | How |
|---|---|---|
| Infrastructure (sandbox crash, missed heartbeat, OPA, Kriterion or provider unreachable, provider 429/5xx) | Hephaestus, automatically | New execution, exponential backoff, at most 3 executions per attempt (a platform setting for now; a project setting later). An execution interrupted by Hephaestus shutting down is retried without counting |
| Failed checks | The agent, within the task | Revision rounds, at most 3 (template setting), then `verification_failed` |
| Policy denied a model call's input, a tool call or an output (`policies.md`) | Nobody: retrying won't change the policy's answer | The execution and the task fail `policy_denied` (a policy that couldn't be evaluated is an infrastructure failure, retried) |
| Agent failure in a subtask | The parent's agent | See Subtask failure |
| Any terminal `failed` task | A person with `task:create`, or the parent | New execution of the same task, with the same pinned inputs; unblocks its dependents |

- **Delivery is idempotent.** Retrying a delivery first checks whether it already happened (e.g. an open PR for the task's branch already exists) and adopts it instead of creating a second one.
- Model calls retry within an execution (with backoff) before the execution itself is failed as `infrastructure`.

### Concurrency

Limits on tasks in a counting state (see the table above), checked when a task leaves `queued`:

| Limit | Set by |
|---|---|
| Per organization | Platform (plan or quota) |
| Per project | Project setting, at most the organization's |
| Per automation | Automation setting |

- **Fair queueing:** Hephaestus starts queued tasks round-robin across organizations, then FIFO within one, so one busy tenant can't starve others. Subtasks of a tree that's already running go before new top-level tasks, so started work finishes first.
- **Concurrency keys:** an automation can set a `concurrencyKey` (e.g. `{{repository}}#{{issue.number}}`) with a policy for a second trigger while a task with the same key is active: `queue` (default), `cancel-previous`, or `skip`. That stops a busy issue from starting five tasks.
  - Built: a top-level task takes `concurrency: { key, policy }` (`TASK_CONCURRENCY_INVALID` on a subtask), through the HTTP API, templates and the `task.create` command. A key is per project and "active" means not finished (`succeeded`, `failed` or `cancelled`), so a task waiting for review or paused for its budget still holds it. `queue`: the queue doesn't start the task while an older unfinished one has its key; `cancel-previous`: those are cancelled (with their subtrees) when it's created; `skip`: it isn't created (`TASK_CONCURRENCY_SKIPPED`, 409, naming the unfinished task). Creates with the same key take turns (an advisory lock), so two never both see none. Kairos makes an automation's key its own (`<automation>:<rendered key>`), so two automations never share one, and a skipped run is `skipped`.
- **Concurrency limits** (built: the per-automation limit in the table above): a top-level task takes `concurrencyLimit: { group, maxActive }` (1 to 100; `TASK_CONCURRENCY_INVALID` on a subtask), through the HTTP API, templates and the `task.create` command. A group is per project; a tree holds one of its slots while any of its tasks is in a counting state (a council's `waiting` plan task holds none, its running subtasks do). `TaskQueue` doesn't start a queued top-level task of the group while `maxActive` other trees of it hold a slot, counted under the organization's advisory lock with the other limits; their subtasks aren't held back, so started trees finish. The task being started brings the limit, so an automation's new limit applies to its next tasks. Kairos sends an automation's `maxActiveTasks` as the group `automation:<automation ID>`.

### Events

Every state change is published as `task.status-changed` (from, to, reason), plus specific events for the moments consumers care about (see `events.md`).

## Open questions

None at the moment.

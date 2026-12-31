# Workflows

How Kairos runs work in steps: tasks one after another, waits, approvals by people, and branches that choose what comes next. Ergon (`../ergon/CLAUDE.md`) and Episteme (`../episteme/CLAUDE.md`) both leave configurable processes to Kairos.

Status: **built in its first form** (Kairos, `../kairos`): definitions and their versions, runs started by automations (Ergon's work assignments included) and by hand, `task`, `wait`, `event`, `approval`, `branch`, `end` and `work` steps (creating and moving Ergon's work, 2026-12-18), `parallel` steps (several branches at once, 2026-12-31), cancelling a run; Iris's pages (2026-12-24), with a step-by-step editor, a form per step type beside the JSON (2026-12-25). Statements without a marker are decided; **(Proposal)** marks what is still to confirm. Related: `automations.md` (what starts a run), `tasks.md` (the tasks steps start), `identity.md` (who may approve), `events.md`.

## Decisions

| Question | Decision |
|---|---|
| **Where** | In **Kairos**, beside automations: a workflow is started by an automation's action, and its steps start tasks in Hephaestus the way automations do (`task.create` through the outbox). |
| **The engine** | Kairos's own, on **its Postgres**: a run's state is rows (the run, one row per step it ran), timers are a column (`wake_at`) that a poller picks up (`SKIP LOCKED`, as schedules do), and what a step waits for arrives as events through Krepis's inbox. **Not Temporal** (decided with the platform's owner): the definitions are data written by people in Iris, most steps wait for events Kairos already receives, and Temporal would add a cluster to every deployment target. The engine sits behind `WorkflowRunsService`, so it can be replaced if needs grow (thousands of concurrent runs, compensation, workflows as code). |
| **Definitions** | A **workflow** is its own resource in a project, with **versions** like Agora's agents: drafts are edited, publishing one deprecates the one published before, and a run pins the version it started with, so a change never alters a run in flight. |
| **Conditions** | **Structured** (JSON): `all`, `any`, `not`, and `field` with `equals`, `in` or `exists`, over the trigger's fields and earlier steps' results. Checked when a version is saved; no expression language. |
| **Approvals** | By **people with `task:approve`** in the project (project admins and approvers; users only, never service accounts: Krepis drops the permission for other tokens). Reusing `task:approve` adds no role or permission. |

## The model

| Concept | What it is |
|---|---|
| Workflow | A named process in one project: `active` or `archived`; its published version (if any); its own service account, once a start by hand needed one. Managed by project admins (`automation:manage`), read by members (`automation:read`). |
| Version | A **definition** (the steps), numbered 1, 2, …: `draft` (replaced with `PUT`), `published` (one at a time) or `deprecated`. |
| Run | One time a workflow ran: the version it pinned, the automation (and automation run) that started it or the person who started it by hand, the work item it's for (Ergon's work started it), the trigger's fields, the service account its tasks run as, the repository link they work in, its current step, `running` → `succeeded`, `failed` or `cancelled`. |
| Step run | One time a step ran (a step can run again in a loop): its key, type, status, result, and for a task step the task; a step in a parallel step's branch also names that step's run (`parentStepRunId`) and the branch, a parallel step its branches' states. |

## Definitions

```json
{
  "start": "triage",
  "steps": {
    "triage":  { "type": "task", "task": { "agentId": "…", "title": "Triage {{trigger.issue.number}}", "instructions": "…" }, "next": "decide", "onFailure": "notify" },
    "decide":  { "type": "branch", "cases": [ { "when": { "field": "steps.triage.outcome", "equals": "succeeded" }, "next": "review" } ], "otherwise": "notify" },
    "review":  { "type": "approval", "title": "Ship the fix for #{{trigger.issue.number}}?", "timeout": "P2D", "next": "fix", "onRejected": "stop", "onTimeout": "stop" },
    "fix":     { "type": "task", "template": { "templateId": "…", "inputs": { "issue": "{{trigger.issue.url}}" } }, "reviewArtifactKinds": ["pull_request"] },
    "notify":  { "type": "wait", "duration": "PT1H", "next": "triage" },
    "stop":    { "type": "end", "outcome": "failed", "message": "Not approved" }
  }
}
```

A step names what comes next; a step with no `next` ends the run, succeeded.

| Step | Does | Goes on to |
|---|---|---|
| `task` | Starts a task in Hephaestus: written here (`task`: agent, title, instructions; the agent left out is the one the work was assigned to, in a run Ergon's work started, else the step is refused, `AGENT_REQUIRED`) or from a template (`template`), with `reviewArtifactKinds` and `workInRepository` (default true: the repository link the automation's event, or the start by hand, gave). Runs as the run's service account, with the automation's pinned knowledge (`context`) and `maxActiveTasks`; in a run Ergon's work started, with the work's context (`workContext`, below). | `next` when the task succeeds; `onFailure` when it fails, is cancelled or Hephaestus refuses it (none: the run fails, `STEP_FAILED`). A paused task (budget) is still running. |
| `wait` | Waits for a `duration` (ISO 8601: `P1D`, `PT2H30M`; 1 minute to 30 days). | `next` |
| `event` | Waits for one of the catalogue's events (`event`, `automations.md`, The platform's events) in the run's project whose fields match `when` (below); with a `timeout` (up to 30 days), it stops waiting then. | `next` when the event comes; `onTimeout` (none: the run fails, `EVENT_TIMED_OUT`) |
| `approval` | Asks people with `task:approve` to approve or reject, with a `title` and `instructions`; with a `timeout` (up to 30 days), it stops waiting then. | `next` when approved; `onRejected` (none: the run fails, `APPROVAL_REJECTED`); `onTimeout` (none: the run fails, `APPROVAL_TIMED_OUT`) |
| `branch` | Takes the first of its `cases` (1 to 20) whose `when` holds. | that case's `next`, else `otherwise` (none: the run ends, succeeded) |
| `end` | Ends the run `succeeded` or `failed`, with a `message`. | – |
| `work` | Acts in Ergon (Acting on work, below): `create` makes a work item in the run's project, `transition` moves one through its lifecycle, `assign` assigns someone to one. | `next` when Ergon did it (or the work item was already there); `onFailure` when Ergon refused it (none: the run fails, `STEP_FAILED`) |
| `parallel` | Runs its `branches` (2 to 10 steps, each starting a path of its own) at once, joined by `join`: `all` (the default) or `any` (Running steps in parallel, below). | `next` when every branch succeeded (`any`: the first one); `onFailure` when one failed (`any`: all of them) (none: the path it's on fails as its branch did) |

**Fields.** Texts (titles, instructions, template inputs) and conditions use the same names:

- `trigger.*`: the fields of the automation's trigger, as in `automations.md` (`trigger.issue.number`, `trigger.schedule.date`, `trigger.task.id`, `trigger.workItem.id`, `trigger.workItem.title`, `trigger.agent.id`, …), or a start by hand's inputs (`trigger.input.<name>`). A workflow doesn't know which automations start it, so any trigger's fields are accepted when it's saved; one the trigger didn't have is empty in a text and missing in a condition. `trigger.issue.title` stays untrusted (`git.md`, Untrusted input): it's never pasted into a task's text but sent as an untrusted input, as automations do.
- `steps.<key>.<result>`: the latest result of an earlier step. Every step has `outcome` (task: `succeeded`, `failed`, `cancelled`, `rejected`; approval: `approved`, `rejected`, `timed_out`; wait: `elapsed`; event: `received`, `timed_out`; branch: `matched`, `otherwise`; parallel: `succeeded`, `failed`, with `branch`, the branch that decided it); a task also `taskId`, `failureReason`, `primaryArtifactId`; an approval `decidedBy` and `comment`; an event step `eventId` and the event's own fields (`steps.merged.pullRequest.url`), missing when it timed out; a work step `workItemId`, `status` (where the work item is now), `assignmentId` (the assignment an `assign` made or found) and `failureReason` (its outcome `created`, `moved`, `assigned`, `unchanged` or `rejected`).
- `run.id`, `workflow.id`, `automation.id` (missing in a run started by hand).

**Conditions:** `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`, `{ "field": "…", "equals": <string, number, boolean or null> }`, `{ "field": "…", "in": [...] }`, `{ "field": "…", "exists": true }`; at most 5 deep. A missing field equals nothing (not even `null`) and doesn't `exist`.

**Checked when a version is saved** (`400` with a JSON Pointer per problem): `start` and every step a step names exist; every step is reachable from `start`; fields name known trigger fields, or a step that exists and a result its type has; an event step's `event` is in the catalogue, its `when` names that event's fields, and the `{{…}}` in its values name known fields; a work step has exactly one of `create`, `transition` and `assign`, an assignee's `versionId` only for an agent, and no untrusted field in its texts; a parallel step's branches are 2 to 10 different steps, not itself, and a branch's steps are its own (a step reached from two branches, or from a branch and the main path, is refused), parallel steps at most 3 deep; a loop must pass through a `task`, `wait`, `event`, `approval`, `work` or `parallel` step (a loop of branches alone would spin); at most 50 steps. Agents, templates and repository links aren't checked: Hephaestus checks them when a step asks, and a refusal fails the step (its `onFailure`).

## Running

1. An automation whose action is `workflow: { workflowId }` fires (any trigger), or a person starts a run by hand (below). The automation's run is `created` with the workflow run's ID (`workflowRunId`); a workflow with no published version, or archived, makes the automation run `rejected` (`WORKFLOW_NOT_PUBLISHED`, `WORKFLOW_ARCHIVED`). Saving the automation checks the workflow is in its project and not archived.
2. The workflow run pins the published version, the trigger's fields, the service account and the repository link, publishes `workflow-run.started`, and runs steps from `start` in the same transaction until one has to wait: a task step's `task.create` (its idempotency key the step run's ID), a wait's or approval's `wake_at`, an event step's event. Branches and ends run at once.
3. What a step waits for moves it on, each in a transaction with the run locked (waits and timeouts are found by step run, `wake_at` on `workflow_step_runs`, since a run waits in several steps at once while a parallel step's branches run): Hephaestus's `task.created` (the step records the task), `task.create-rejected`, `task.succeeded`, `task.failed`, `task.cancelled` (one handled before its task's `task.created` is held, `workflow_task_cancellations`, and ends the step once the task is known; held ones are forgotten after a day, since every cancelled task Kairos doesn't know lands there); the catalogue's events for event steps (below); the poller (`WORKFLOW_INTERVAL_MS`, 10 s) for waits and approval and event timeouts; people's approvals and rejections (`POST …/runs/{runId}/steps/{stepRunId}/approve` or `/reject`, with a comment).
4. A run ends `succeeded`, `failed` (with a code and message: `STEP_FAILED`, `APPROVAL_REJECTED`, `APPROVAL_TIMED_OUT`, `EVENT_TIMED_OUT`, `END`, `STEP_LIMIT_REACHED`) or `cancelled` (`POST …/runs/{runId}/cancel`, `automation:manage`: a running task is cancelled with Hephaestus's `task.cancel`), and publishes `workflow-run.ended`.

- **No endless runs:** at most **200 step runs** per run (**Proposal**); the next fails the run `STEP_LIMIT_REACHED`.
- **No loops between automations:** a task a workflow started counts as its automation's (`automations.md`, Task outcomes): it never fires that automation, nor anything if that automation has a task outcome trigger. A task of a run started by hand counts as no automation's: like any task Kairos requested, it fires only automations with `includeAutomationTasks`.
- **Approvals** publish `workflow-run.approval-requested`, which Kerykes turns into a notification for the project's approvers (in-app and email, `notifications.md`), and are decided once: a second decision, or one on a step that isn't waiting, is a `409` (`WORKFLOW_STEP_NOT_WAITING`).
- **Archiving** a workflow keeps its runs going; it can't be started again. **(Proposal)** cancel its runs too.

### Waiting for an event

```json
"merged": {
  "type": "event",
  "event": "proxenos.git.pull-request.updated",
  "when": { "all": [
    { "field": "pullRequest.number", "equals": "{{steps.fix.prNumber}}" },
    { "field": "pullRequest.state", "equals": "merged" }
  ] },
  "timeout": "P7D", "next": "announce", "onTimeout": "remind"
}
```

An event step waits for one of the event triggers' catalogue (`GET /v1/automation-events`): a work item's status (`ergon.work-item.status-changed`), a pull request opened, merged or closed (`proxenos.git.pull-request.updated`), knowledge accepted, an artifact approved, …

- **`when`** is a condition over **the event's own fields**, unprefixed (`to`, `workItem.id`, `pullRequest.state`), as an event trigger's. Its string values may name the run's fields (`{{trigger.workItem.id}}`, `{{steps.<key>.<result>}}`), filled in **when the step starts** and kept on the step run (`event.when` in its detail), so a later change to the run doesn't move what it waits for. Left out, the first such event in the project ends the wait.
- **Which events:** those of the run's project (for a push or a pull request, any project the repository is linked to), from any actor, Aether-os's own too: a step waits for one event and then goes on, so it can't loop the way an automation could. Events from before the step started don't count, nor events once it timed out or the run was cancelled. Each event moves every run waiting for it whose condition holds (the inbox's transaction, each run locked; a redelivered event finds nothing waiting).
- **Before automations:** when one event both ends waits and fires automations, the waits go first, so a run the event starts never takes that same event for one of its own steps.
- **Result:** `outcome` `received`, `eventId`, and the event's fields (`steps.merged.pullRequest.url`); on a timeout `outcome` `timed_out` and `eventId` null.

### Running steps in parallel

```json
"checks": { "type": "parallel", "branches": ["tests", "review"], "join": "all", "next": "ship", "onFailure": "fix" },
"tests":  { "type": "task", "task": { "agentId": "…", "title": "Run the suite", "instructions": "…" } },
"review": { "type": "approval", "title": "Looks right?", "next": "docs" },
"docs":   { "type": "task", "template": { "templateId": "…" } }
```

A parallel step starts each of its `branches` at once, each a path (here `tests`, and `review` then `docs`) run as the main path is: a step's `next` within the branch, a step with nowhere to go ending the branch succeeded, a failure that would fail the run (no `onFailure`, an `end` step that fails, `AGENT_REQUIRED`, …) failing the branch; an `end` step ends its branch, not the run.

- **Joining:** with `join: all` the step goes on to `next` once every branch succeeded, and to `onFailure` as soon as one fails; with `join: any`, to `next` on the first success and to `onFailure` once all have failed. Without `onFailure`, the deciding branch's failure (its code, message and step) fails the path the parallel step is on: the run, or the branch it's in.
- **Once decided**, what still runs in the other branches is cancelled: their tasks with `task.cancel`, approvals and waits no longer decidable (`409`), branches that hadn't started never start. The step's result: `outcome` (`succeeded` or `failed`) and `branch` (the branch that decided it).
- **A branch's steps are its own:** no step is reached from two branches, or from a branch and the main path (checked when the version is saved), so a step always knows which branch it's in; branches don't join each other, only at their parallel step. Parallel steps nest, at most 3 deep.
- **The run's `currentStep`** is the main path's step: the parallel step while its branches run. Its step runs say where they are (`parentStepRunId`, `branch`), and the parallel step's run lists its branches and their states (`running`, `succeeded`, `failed`, `cancelled`). The 200 step runs count every branch's; reaching it ends the whole run. Cancelling the run cancels every branch.

### Started by Ergon's work

An `ergon.work-assigned` automation (`automations.md`, Work assigned to agents) can start a workflow instead of the work item's task. Kairos reads the work item as the automation, as it does for a task (gone, closed or reassigned: the automation run is `skipped`), and the run keeps the work item (`workItemId`) and its context. Its fields are the work's (`trigger.workItem.id`, `.type`, `.title`, `trigger.agent.id`); a task step that names no agent runs the agent the work was assigned to, and every task step carries the **work context** `{ workItemId, organizationId, agentId (the step's agent), departmentId, teamId }`, so Ergon follows each of its tasks (a started task moves the work to `in_progress`, a succeeded one to `in_review`).

### Acting on work

```json
"followUp": {
  "type": "work",
  "create": {
    "type": "bug", "title": "Follow up on {{trigger.workItem.title}}",
    "parentId": "{{trigger.workItem.id}}", "status": "todo",
    "acceptanceCriteria": ["The customer has an answer"]
  },
  "next": "submit"
},
"submit": {
  "type": "work",
  "transition": { "action": "submit", "reason": "Drafted by {{steps.draft.taskId}}" },
  "next": "review"
},
"review": {
  "type": "work",
  "assign": {
    "workItemId": "{{steps.followUp.workItemId}}",
    "assignee": { "kind": "team", "id": "{{trigger.input.reviewers}}" },
    "role": "reviewer"
  },
  "onFailure": "notify"
}
```

A work step creates, moves or assigns Ergon's work (`../ergon/CLAUDE.md`, Commands): exactly one of `create`, `transition` and `assign`.

- **Sent as commands**, through Kairos's outbox to `ergon.commands`, so a run goes on when Ergon is back: `work-item.create`, `work-item.transition` and `work-item.assign`, each with the step run's ID as its `eventId` (the idempotency key), as Kairos (a platform service: Ergon checks no permission, the broker is the trust boundary, but everything else, such as an archived project, an action its status doesn't allow, review required or open children). The step waits for Ergon's answer: `work-item.created` or `.create-rejected`, `work-item.transition-completed` or `.transition-rejected`, `work-item.assign-completed` or `.assign-rejected`. A run cancelled meanwhile ignores it.
- **`create`**: `type`, `title`, `description`, `expectedOutcome`, `acceptanceCriteria` (texts, keyed `AC-1`, `AC-2`, … in Ergon; one that comes out empty is left out), `priority`, `status` (`backlog` or `todo`), `needsReview`, and `parentId` (the work it's part of, e.g. `{{trigger.workItem.id}}`; left empty, none). Always in the run's project, its source `automation`, created by Kairos; an `assign` step after it assigns it (`{{steps.<key>.workItemId}}`). Not yet: its department and team.
- **`transition`**: `action` (`plan`, `defer`, `start`, `stop`, `submit`, `request_changes`, `approve`, `complete`, `cancel`, `reopen`; Ergon's lifecycle), `workItemId` (a text, e.g. `{{steps.followUp.workItemId}}`; left out, the work item the run is for, when Ergon's work started it) and `reason` (kept in the work's activity). No `If-Match`: the action applies to the work item as it is then. Work already where the action leads (moved by its task, `in_progress` when the task starts and `in_review` when it succeeds) is `unchanged`, not refused, so a workflow can say what it wants without racing Ergon. Only work in the run's project: another project's is refused (`NOT_FOUND`).
- **`assign`**: `assignee` (`kind`: `person`, `team`, `agent` or `council`; `id`, a text, e.g. `{{trigger.agent.id}}` or `{{trigger.input.reviewer}}`; `versionId`, an agent's version, for an agent only), `role` (`responsible`, the default, `contributor`, `reviewer`, `observer`), `workItemId` (as `transition`'s: left out, the run's work item) and `reason`. Ergon assigns as it does on `POST …/assignments`: only an assignee the organization has (`UNKNOWN_ASSIGNEE`, `AGENT_ARCHIVED`, …), not on closed work (`WORK_ITEM_CLOSED`), a new `responsible` one ending the current one. One already holding the role keeps it: `unchanged`, never refused. The result carries `assignmentId`. An agent made `responsible` is started by the project's `ergon.work-assigned` automations as for any assignment, **except the automation whose run made it**: Ergon's `work-assignment.changed` carries the command's ID (`commandId`), Kairos finds the step run and leaves that automation out, so a workflow handing work to another agent never starts itself again. Only work in the run's project (another's is `NOT_FOUND`).
- **Refused at once**, without sending anything: a transition or assignment with no work item (none named, and the run isn't for one: `WORK_ITEM_REQUIRED`), a `workItemId` or `parentId` that isn't a UUID once filled in (`INVALID_WORK_ITEM_ID`), and an assignee's `id` or `versionId` that isn't (`INVALID_ASSIGNEE_ID`); the step goes to `onFailure`, else the run fails.
- **Untrusted input stays out**: an issue's title (`trigger.issue.title`) can't be used in a work step's texts (`400` when the version is saved), since it would become work content as if a person wrote it (`git.md`, Untrusted input); link the issue (`{{trigger.issue.url}}`) instead.
- **No loops:** Ergon's events about work Kairos created or moved have Kairos as their actor, so they fire no event trigger (`automations.md`, The platform's events); an event step still sees them.

### Starting by hand

`POST …/workflows/{workflowId}/runs` (`automation:manage`) starts the published version with `inputs` (at most 20, `trigger.input.<name>`), an optional repository link of the project, and the service account its tasks run as: one named (it needs a role in the project), or **the workflow's own**. The first start that needs it makes it, as an automation's is made (`automations.md`, Its own service account): in Pistis, with organization `member` and project `editor` in Polis, all with the caller's token, outside a transaction (two starts racing keep the first). Archiving the workflow disables it. The run has no automation (`automationId` null), records who started it (`startedBy`), and answers with its detail once every step that didn't have to wait has run. `409` when nothing is published (`WORKFLOW_NOT_PUBLISHED`) or the workflow is archived (`WORKFLOW_ARCHIVED`), and when the project doesn't accept writes. Its approvals notify the project's approvers like any other, linking to the run's page in Iris.

## API

Under `/v1/organizations/{organizationId}/projects/{projectId}`:

| Route | Does | Permission |
|---|---|---|
| `GET`, `POST /workflows` | list (`?status=`), create (`name`, `description`) | read, manage |
| `GET`, `PUT /workflows/{workflowId}`, `POST …/archive` | read, rename, archive | read, manage |
| `GET`, `POST /workflows/{workflowId}/versions` | list, create a draft (`definition`) | read, manage |
| `GET`, `PUT …/versions/{versionId}`, `POST …/publish` | read, replace a draft, publish it | read, manage |
| `GET /workflows/{workflowId}/runs`, `GET …/runs/{runId}` | runs (newest first), one run with its step runs | read |
| `POST /workflows/{workflowId}/runs` | start a run by hand (`inputs`, `serviceAccountId`, `repositoryLinkId`) | manage |
| `POST …/runs/{runId}/cancel` | cancel a running run | manage |
| `POST …/runs/{runId}/steps/{stepRunId}/approve`, `/reject` | decide an approval (`comment`) | `task:approve` |

Read is `automation:read`, manage `automation:manage`. Changes take `If-Match` (`api.md`).

## Not yet

- Waiting for any of several events in one step, and for events outside the catalogue. A task step that takes the work item's own brief.
- Work steps that assign work, comment on it or link artifacts to it (Ergon has commands for creating and moving work only).
- Events for the definitions (`workflow.*`), as Agora's.

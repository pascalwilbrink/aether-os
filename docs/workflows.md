# Workflows

How Kairos runs work in steps: tasks one after another, waits, approvals by people, and branches that choose what comes next. Ergon (`../ergon/CLAUDE.md`) and Episteme (`../episteme/CLAUDE.md`) both leave configurable processes to Kairos.

Status: **built in its first form** (Kairos, `../kairos`): definitions and their versions, runs started by automations, `task`, `wait`, `approval`, `branch` and `end` steps, cancelling a run. Statements without a marker are decided; **(Proposal)** marks what is still to confirm. Related: `automations.md` (what starts a run), `tasks.md` (the tasks steps start), `identity.md` (who may approve), `events.md`.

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
| Workflow | A named process in one project: `active` or `archived`; its published version (if any). Managed by project admins (`automation:manage`), read by members (`automation:read`). |
| Version | A **definition** (the steps), numbered 1, 2, …: `draft` (replaced with `PUT`), `published` (one at a time) or `deprecated`. |
| Run | One time a workflow ran: the version it pinned, the automation (and automation run) that started it, the trigger's fields, the service account its tasks run as, the repository link they work in, its current step, `running` → `succeeded`, `failed` or `cancelled`. |
| Step run | One time a step ran (a step can run again in a loop): its key, type, status, result, and for a task step the task. |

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
| `task` | Starts a task in Hephaestus: written here (`task`: agent, title, instructions) or from a template (`template`), with `reviewArtifactKinds` and `workInRepository` (default true: the repository link the automation's event gave). Runs as the starting automation's service account, with its pinned knowledge (`context`) and `maxActiveTasks`. | `next` when the task succeeds; `onFailure` when it fails, is cancelled or Hephaestus refuses it (none: the run fails, `STEP_FAILED`). A paused task (budget) is still running. |
| `wait` | Waits for a `duration` (ISO 8601: `P1D`, `PT2H30M`; 1 minute to 30 days). | `next` |
| `approval` | Asks people with `task:approve` to approve or reject, with a `title` and `instructions`; with a `timeout` (up to 30 days), it stops waiting then. | `next` when approved; `onRejected` (none: the run fails, `APPROVAL_REJECTED`); `onTimeout` (none: the run fails, `APPROVAL_TIMED_OUT`) |
| `branch` | Takes the first of its `cases` (1 to 20) whose `when` holds. | that case's `next`, else `otherwise` (none: the run ends, succeeded) |
| `end` | Ends the run `succeeded` or `failed`, with a `message`. | – |

**Fields.** Texts (titles, instructions, template inputs) and conditions use the same names:

- `trigger.*`: the fields of the automation's trigger, as in `automations.md` (`trigger.issue.number`, `trigger.schedule.date`, `trigger.task.id`, …). A workflow doesn't know which automations start it, so any trigger's fields are accepted when it's saved; one the trigger didn't have is empty in a text and missing in a condition. `trigger.issue.title` stays untrusted (`git.md`, Untrusted input): it's never pasted into a task's text but sent as an untrusted input, as automations do.
- `steps.<key>.<result>`: the latest result of an earlier step. Every step has `outcome` (task: `succeeded`, `failed`, `cancelled`, `rejected`; approval: `approved`, `rejected`, `timed_out`; wait: `elapsed`; branch: `matched`, `otherwise`); a task also `taskId`, `failureReason`, `primaryArtifactId`; an approval `decidedBy` and `comment`.
- `run.id`, `workflow.id`, `automation.id`.

**Conditions:** `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`, `{ "field": "…", "equals": <string, number, boolean or null> }`, `{ "field": "…", "in": [...] }`, `{ "field": "…", "exists": true }`; at most 5 deep. A missing field equals nothing (not even `null`) and doesn't `exist`.

**Checked when a version is saved** (`400` with a JSON Pointer per problem): `start` and every step a step names exist; every step is reachable from `start`; fields name known trigger fields, or a step that exists and a result its type has; a loop must pass through a `task`, `wait` or `approval` step (a loop of branches alone would spin); at most 50 steps. Agents, templates and repository links aren't checked: Hephaestus checks them when a step asks, and a refusal fails the step (its `onFailure`).

## Running

1. An automation whose action is `workflow: { workflowId }` fires (any trigger but `ergon.work-assigned`, **Proposal**: later). Its run is `created` with the workflow run's ID (`workflowRunId`); a workflow with no published version, or archived, makes the automation run `rejected` (`WORKFLOW_NOT_PUBLISHED`, `WORKFLOW_ARCHIVED`). Saving the automation checks the workflow is in its project and not archived.
2. The workflow run pins the published version, the trigger's fields, the service account and the repository link, publishes `workflow-run.started`, and runs steps from `start` in the same transaction until one has to wait: a task step's `task.create` (its idempotency key the step run's ID), a wait's or approval's `wake_at`. Branches and ends run at once.
3. What a step waits for moves it on, each in a transaction with the run locked: Hephaestus's `task.created` (the step records the task), `task.create-rejected`, `task.succeeded`, `task.failed`, `task.cancelled`; the poller (`WORKFLOW_INTERVAL_MS`, 10 s) for waits and approval timeouts; people's approvals and rejections (`POST …/runs/{runId}/steps/{stepRunId}/approve` or `/reject`, with a comment).
4. A run ends `succeeded`, `failed` (with a code and message: `STEP_FAILED`, `APPROVAL_REJECTED`, `APPROVAL_TIMED_OUT`, `END`, `STEP_LIMIT_REACHED`) or `cancelled` (`POST …/runs/{runId}/cancel`, `automation:manage`: a running task is cancelled with Hephaestus's `task.cancel`), and publishes `workflow-run.ended`.

- **No endless runs:** at most **200 step runs** per run (**Proposal**); the next fails the run `STEP_LIMIT_REACHED`.
- **No loops between automations:** a task a workflow started counts as its automation's (`automations.md`, Task outcomes): it never fires that automation, nor anything if that automation has a task outcome trigger.
- **Approvals** publish `workflow-run.approval-requested`, which Kerykes turns into a notification for the project's approvers (in-app and email, `notifications.md`), and are decided once: a second decision, or one on a step that isn't waiting, is a `409` (`WORKFLOW_STEP_NOT_WAITING`).
- **Archiving** a workflow keeps its runs going; it can't be started again. **(Proposal)** cancel its runs too.

## API

Under `/v1/organizations/{organizationId}/projects/{projectId}`:

| Route | Does | Permission |
|---|---|---|
| `GET`, `POST /workflows` | list (`?status=`), create (`name`, `description`) | read, manage |
| `GET`, `PUT /workflows/{workflowId}`, `POST …/archive` | read, rename, archive | read, manage |
| `GET`, `POST /workflows/{workflowId}/versions` | list, create a draft (`definition`) | read, manage |
| `GET`, `PUT …/versions/{versionId}`, `POST …/publish` | read, replace a draft, publish it | read, manage |
| `GET /workflows/{workflowId}/runs`, `GET …/runs/{runId}` | runs (newest first), one run with its step runs | read |
| `POST …/runs/{runId}/cancel` | cancel a running run | manage |
| `POST …/runs/{runId}/steps/{stepRunId}/approve`, `/reject` | decide an approval (`comment`) | `task:approve` |

Read is `automation:read`, manage `automation:manage`. Changes take `If-Match` (`api.md`).

## Not yet

- **Iris's pages** (workflows, their versions in an editor, runs and approvals). Until then, an approval's notification links to the automation that started the run.
- Starting a run by hand or from Ergon's work (`ergon.work-assigned`), with the workflow's own service account.
- Waiting for an event (a work item's status, a pull request merged), steps that act in Ergon (create or transition work), running steps in parallel.
- Events for the definitions (`workflow.*`), as Agora's.
- **A cancellation that overtakes the task's creation:** if Kairos handles a task step's `task.cancelled` before its `task.created`, the step isn't known by its task yet and the cancellation is dropped, leaving the run waiting on a task that won't end (it can still be cancelled). Rare, since Hephaestus publishes them in order; to fix, keep the cancellation until `task.created` arrives.

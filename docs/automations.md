# Automations

How Kairos turns something that happens (a GitHub issue, work assigned to an agent, a time on a schedule; later a Slack message, a Jira ticket) into a task an agent runs.

Status: built in its first form (Kairos, `../kairos`); sections marked **Proposal** are not agreed yet. Related: `workflows.md` (an action that starts a workflow: tasks, waits, branches and approvals), `tasks.md` (tasks, templates, concurrency keys), `git.md` (where GitHub events come from, untrusted input), `events.md` (the `task.create` command), `identity.md` (who tasks run as).

## The model

| Concept    | What it is                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automation | A **trigger** bound to the **task** an agent runs, in one project. `active`, `paused` or `archived`. Managed by the project's admins (`automation:manage`), read by its members (`automation:read`).                                                                                                                                                                                                              |
| Trigger    | What fires it. Built: a GitHub issue event from Proxenos (`github.issue.opened`, `github.issue.labeled`, `github.issue-comment.created`), with filters; **work assigned to an agent** in Ergon (`ergon.work-assigned`, below); a **schedule** (`schedule`, below); and a **task's outcome** in Hephaestus (`hephaestus.task`, below).                                                                                                                                            |
| Action     | The task: written in the automation (agent, title, instructions) or from a Hephaestus task template (template, version or latest, inputs), the service account it runs as (its own, made by Kairos, when none is named: Its own service account, below), whether it works in the event's repository, and which artifact kinds need approval. Or, instead of a task, a **workflow** to start (`workflow: { workflowId }`, `workflows.md`): its published version runs with the trigger's fields, and the run records the workflow run (`workflowRunId`); review kinds and concurrency keys are its steps' business, so the action takes neither. Texts and inputs can use the event's fields (`{{issue.number}}`, `{{issue.title}}`, `{{issue.url}}`, `{{repository}}`, `{{author}}`, `{{label}}`). |
| Run        | One time it fired: the event, and the task it started or why Hephaestus refused it.                                                                                                                                                                                                                                                                                                                               |

## Firing

1. Proxenos publishes a verified GitHub event with the repository's links to projects (`git.md`, Webhooks).
2. Kairos matches it against the organization's active automations for that event: the repository is linked to the automation's project (and is the trigger's repository, if it names one), the author has at least the trigger's role on the repository (default `write`; unknown counts as untrusted), it isn't a pull request's conversation unless asked, it isn't Aether-os's own bot unless asked, and the trigger's label was added or is on the issue.
3. Each matching automation gets a run, at most one per event, and Kairos sends Hephaestus a `task.create` command (`events.md`, Commands) in the same transaction, through the outbox: a trigger survives Hephaestus being down. The run's ID is the command's idempotency key.
4. Hephaestus answers with `task.created` or `task.create-rejected` (an unpublished agent, an archived project, invalid fields, …); the run records it. Nothing is retried after a rejection: the automation needs fixing.

**Concurrency keys** (`tasks.md`, Concurrency): an action can set a key using the event's fields, e.g. `{{repository}}#{{issue.number}}` (Iris starts new automations with that one, policy `queue`), and a policy for a task while an earlier one of the same automation with the same key hasn't finished: `queue` (it waits), `cancel-previous` (the earlier one is cancelled) or `skip` (no task; the run is `skipped`). Kairos prefixes the automation's ID, so two automations never block each other; a key longer than 160 characters once filled in is hashed.

**At most so many at once** (`tasks.md`, Concurrency, per automation): `action.maxActiveTasks` (1 to 100; null, the default, for no limit beyond the project's) goes on each task as `concurrencyLimit` with the group `automation:<automation ID>`, so Hephaestus starts at most that many of the automation's task trees at once and the rest wait `queued` (the run is `created`, not held back in Kairos). A tree counts while any of its tasks is running; its subtasks are never held back. Changing the limit applies to tasks fired afterwards.

The issue's title (and later its body) is written by whoever opened it: it reaches the agent as untrusted input (`git.md`, Untrusted input), which is why automations fire only for collaborators with write access by default. Kairos never pastes it into the task's text: it leaves `{{issue.title}}` there and sends the title as an `untrustedInputs` entry (with where it came from), which Hephaestus marks as data in the agent's prompt. An automation can also pin knowledge on every task it starts (`action.context`).

## Work assigned to agents

The way agents start on Ergon's work (`../ergon/CLAUDE.md`, decided: Kairos starts agents, Ergon never calls Hephaestus). A trigger `{ type: 'ergon.work-assigned', agentId?, repositoryLinkId? }` fires on Ergon's `work-assignment.changed` when an agent becomes `responsible` for a work item in the automation's project (the trigger's agent only, if it names one). Its action gives neither `task` nor `template`: the task is the work item's. Or it gives a `workflow` (`workflows.md`, Started by Ergon's work): its run carries the work item, and its task steps run in the work's context.

1. Kairos reads the work item from Ergon (`GET …/work-items/{id}` with its own token, `platform:read`; Ergon not answering leaves the event to be retried).
2. Each matching automation gets a run, at most one per event. Work that's gone, `done` or `cancelled`, or whose responsible agent changed meanwhile, makes the run `skipped` (`WORK_ITEM_NOT_FOUND`, `WORK_ITEM_CLOSED`, `WORK_ITEM_REASSIGNED`).
3. Otherwise `task.create` (or, for a `workflow`, a workflow run) with the work item's title, description (its title when empty), requirements, expected outcome, constraints and acceptance criteria (as `manual` checks, confirmed by the reviewer), the assigned agent, the action's service account, review kinds, pinned knowledge and concurrency key (fields `{{workItem.id}}`, `{{workItem.type}}`, `{{agent.id}}`), the trigger's repository link, and the **work context** `{ workItemId, organizationId, agentId, departmentId, teamId }` (the work item's department and team, set by the UI). Hephaestus keeps it on the task (`workContext`), shows it in the agent's prompt, gives it to the agent's tools (Mastra's request context, `aether.workContext`) and puts it on `task.created`.

Work outside a project starts no agent (a task belongs to a project). The assignment's pinned agent version isn't used yet: the task runs the agent's published version, as every task does.

## Schedules

A trigger `{ type: 'schedule', cron, timezone?, repositoryLinkId? }` fires at the times a five-field cron expression names (`0 9 * * 1-5`, or `@daily` and the like), read in an IANA time zone (`UTC` by default; daylight saving time followed). Its action is a task or a template like an issue trigger's; their texts and the concurrency key can use `{{schedule.time}}` (when it was due, ISO 8601 in UTC) and `{{schedule.date}}` (its date in the time zone), and the task works in the trigger's repository link, if it names one. Nobody outside writes anything a schedule fires with, so there are no untrusted inputs.

- **Checked when saved:** an expression that isn't five fields, never fires or fires more often than every 5 minutes, or an unknown time zone, is a `400` pointing at `/trigger/cron` or `/trigger/timezone`.
- **When it fires next** is kept on the automation (`nextFireAt`, in the API; null for other triggers and for paused or archived automations). Creating it, changing its trigger and resuming it count from that moment, so **times while it was paused never fire**.
- **Firing:** every `SCHEDULE_INTERVAL_MS` (30 s) each instance of Kairos looks for active schedules whose time has come and fires each in a transaction of its own, the automation locked (`SKIP LOCKED`, so instances share the work): a run for the time it was due, its `task.create` and `automation.triggered` (`triggerType: schedule`, `webhookDeliveryId` null) through the outbox, and the next time. The run's source event ID is derived from the automation and the time, so one time never fires twice, even if two instances raced.
- **Times missed while Kairos was down fire once**, for the latest of them; the run says how many it stood for (`missed`). A concurrency key such as `{{schedule.date}}` with `skip` keeps a slow task from piling up behind itself.
- `nextFireAt` isn't part of the automation's `version` (`api.md`, Optimistic concurrency): Kairos moves it as it fires, and an edit made in the meantime isn't refused for it.
- Not yet: a schedule ending on a date, firing once (a time instead of an expression), and pausing schedules of a suspended organization or archived project (until then Hephaestus refuses their tasks and each run says so).

## Task outcomes

A trigger `{ type: 'hephaestus.task', outcomes, agentId?, failureReasons?, includeSubtasks?, includeAutomationTasks?, repositoryLinkId? }` fires when a task in the automation's project ends one of the ways it names: `failed`, `succeeded` or `paused` (Hephaestus's `task.failed`, `task.succeeded`, `task.paused`, which carry the task's `agentId`). A task that failed can start one that looks into it; one that succeeded, a follow-up. `task.cancelled` isn't one: people cancel tasks on purpose.

- **Filters:** the agent that ran it (`agentId`); for failures only, the reasons (`failureReasons`, Hephaestus's `TaskFailureReason`s: setting them doesn't hold back `succeeded` or `paused`, and naming them without `failed` among the outcomes is a `400` at `/trigger/failureReasons`); top-level tasks only, unless `includeSubtasks`.
- **Fields:** `{{task.id}}`, `{{task.topLevelId}}`, `{{task.outcome}}`, `{{task.failureReason}}`, `{{task.budgetScope}}`, `{{task.primaryArtifactId}}` and `{{agent.id}}`. All come from Hephaestus, so there are no untrusted inputs; the new task reads the old one's artifacts itself.
- **No loops.** Tasks Kairos started (`requestedBy` `kairos`: its `task.create` commands are sent as the service) fire only automations with `includeAutomationTasks`, never the automation that started them, and nothing at all when the automation that started them has a task outcome trigger itself, so a chain is at most one step long. Kairos finds the automation behind a task by its runs (`automation_runs.task_id`, indexed, migration `AutomationRunTaskIds`); when the outcome arrives before Hephaestus's `task.created` answer has, the event is retried until it has.
- **Firing:** like the other triggers, a run (its event: the source task, the outcome, the agent, the failure reason), the `task.create` and `automation.triggered` (`triggerType: hephaestus.task.<outcome>`, `webhookDeliveryId` null) in the event's transaction; a redelivered event fires once (the inbox, and the run's source event ID).
- Not yet: Iris's form (such automations are made through Kairos's API, and Iris sums them up), and conditions on the task's template or criteria.

## Its own service account

Every automation runs its tasks as a service account (`identity.md`: tasks never run as a user), the action's `serviceAccountId`.

- **Created without one, an automation gets its own:** Kairos makes it in Pistis (`Automation: <name>`, its description naming the automation), then makes it an organization `member` and a project `editor` in Polis (the least a task needs: `model:invoke` and the rest of the task token's permissions), **with the caller's own token**, so Pistis and Polis check their permissions (`service-account:manage`, `member:manage`, `project-member:manage`, which whoever may manage automations has) and Kairos gets no platform permission. Then it stores the automation with `ownServiceAccount: true`.
- **Nothing half made:** the calls are made before the automation is stored, outside any transaction. A membership refused disables the account again; storing it failing disables it too. Pistis's and Polis's refusals come back with their status and code (`upstream` naming who refused), and not answering is a `503`; nothing is stored then.
- **Kept on a change:** a `PUT` without `serviceAccountId` keeps the current account; one naming another is refused for an automation with its own (`400` at `/action/serviceAccountId`).
- **Disabled when archived:** archiving disables its own account in Pistis first, with the caller's token (Pistis not answering is a `503`, and the automation stays as it was). Its memberships stay: a disabled account gets no token. (Proposal) Remove them too.
- **Acting as it** (`identity.md`, Delegation): what Kairos reads for an automation it reads with an **automation token** from Pistis (`sub` = the account, `act` = Kairos, its project and `automation_id`, 5 minutes, cached until its last minute), never with its own: Ergon's work item for a work trigger. Pistis refusing the account (disabled, no role in the project) or Ergon refusing it makes the run `skipped` with `AUTOMATION_ACCESS_DENIED`; Pistis not answering leaves the event for a retry. The tasks themselves run on Hephaestus's task tokens for the same account.
- **Naming an existing one** is still allowed (`ownServiceAccount: false`): Kairos never changes or disables it, and it needs a role in the project.

## Not yet

- **Only its own service account** (Proposal): drop naming an existing one, after moving existing automations onto their own.
- **Comment filters:** Proxenos's events don't carry the comment's body (it's in the stored delivery), so a comment trigger can't yet require e.g. `/aether` at its start.
- **Automation templates** (`tasks.md`): predefined `task_plan`s materialized when the trigger fires.
- **Other triggers:** Slack and Jira (through Proxenos).
- **Watching automations and notifications** (Kerykes).

Iris has the pages: a project's automations, creating and changing one, pausing, resuming and archiving it, and its runs (`../ui/iris/CLAUDE.md`). Its form writes GitHub issue triggers only: work and schedule automations are made through Kairos's API for now, and Iris shows them, their runs, and their pause, resume and archive buttons.

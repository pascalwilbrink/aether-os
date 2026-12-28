# Agent outcomes: are agents getting better?

**Status:** design (2026-12-27); steps 1 to 4 built (regressions detected, told and marked, step 4; the signals in Hephaestus: feedback, `artifact.delivery-changed`, `task.outcome-recorded`, Iris's rating on the task page; Kriterion's `task_outcomes`, measures with intervals, version comparisons, `org:insights:read`, retention, each task's cost from Pylon, the backfill: Hephaestus's `task.outcome-announced`). Queued after multi-factor authentication (`mfa.md`). It details phase 2 of `learning.md` (learning signals) and adds what that phase left out: **looking at them over time**, per agent and per version, so an organization can tell whether its agents are improving, holding steady or getting worse.

Today the answer to "are my agents getting smarter?" is "nobody can tell". Hephaestus records how every task went (verification rounds, reviews, failures, cost), Kriterion evaluates an exact agent version on a suite, and Pylon knows what everything cost. But no service puts a task's outcome next to its agent version, and no page shows a trend. Agents only change through versions people publish and knowledge people accept (`learning.md`). So the question is really two questions: **did the version we published do better than the one before**, and **is this agent's work getting better over the weeks**.

## Decisions (proposed)

| Question | Decision |
|---|---|
| **Who keeps outcomes** | **Kriterion.** Judging whether work is good enough is its job (`kriterion/CLAUDE.md`), it already consumes Hephaestus's task events for evaluations, and `skills.md` already has it keeping quality per version. Hephaestus stays the source of truth for tasks; Kriterion keeps one **outcome** per task, built from events, for reading across tasks. |
| **Production and evaluation stay apart** | Two kinds of evidence, never added together. **Production outcomes** are every real task: realistic, but noisy (tasks differ week to week). **Evaluations** are a suite run against one exact version (`kriterion/CLAUDE.md`): comparable, but only as good as the suite. Pages show both side by side. Tasks Kriterion requested for evaluations (`requestedBy` `kriterion`) never count as production. |
| **The unit** | A **top-level task or subtask with an agent version**, once it reaches a final state (`succeeded`, `failed`, `cancelled`). Session turns and council deliberations aren't counted in the first form (no definition of done to measure against); a council's delegated tasks are ordinary tasks and count. |
| **Outcomes change after the task ends** | A pull request is merged days later, and a person rates the work a week later. So an outcome is **one row per task, updated** from several events (each change bumping its version), not an immutable record. Trends read the row as it is now. |
| **Feedback** | People rate a task's result `good` or `bad`, with an optional comment, on the task page in Iris (`PUT …/tasks/{taskId}/feedback/mine`, `task:read`, a person's own token only, a finished task only (`TASK_NOT_FINISHED`), one per person per task, replaceable, `DELETE …/feedback/mine` withdraws it; `GET …/feedback` lists them with the counts). Kept in Hephaestus with the task, published as `task.feedback-recorded` **without the comment** (the comment stays in Hephaestus). People only in the first form; service accounts rating outcomes (a deploy that failed) is an open question. |
| **No content anywhere** | Outcomes hold IDs, counts, states, scores and amounts: never a brief, an artifact, a prompt, a review comment or a feedback comment. A page that wants the content links to the task in Iris, read with the person's own permissions. |
| **Honest comparisons** | Every rate shows how many tasks it's based on and a 95% interval (Wilson's, for proportions). Two versions are called **better** or **worse** only when their intervals don't overlap and each has at least 20 outcomes; otherwise **no clear difference** (or **too few to tell**). Because the mix of work shifts, a comparison can be restricted to **the same templates** (tasks from task templates both versions ran), which the version comparison does by default when there are enough. |
| **Over time** | Trends are **per week** (ISO weeks, UTC), per agent, with the version that ran marked on the line, so a change after publishing a version is visible as such. Weeks with fewer than 5 outcomes are drawn but faded. |
| **Regressions are told** | When a newly published version has 20 outcomes and is clearly **worse** than its predecessor on success rate or first-round pass rate (as above), Kriterion publishes `agent-version.regression-detected` once per version and measure; Kerykes tells the organization's owners and admins (who include whoever published it: only they may publish, `agent:publish`). Rolling back stays a person's decision: publishing the earlier version again (`agents` in Agora). |
| **Permissions** | Reading outcomes of a project: `task:read` in it (as its tasks). Across the organization (Atlas): a new organization permission **`org:insights:read`** (owners and admins), in Krepis's table; the figures are aggregates, with task links only where the person may read the task. |
| **Retention and deletion** | Outcomes are kept 400 days (as Mnemon's entries), then pruned. They're tenant data: purged with the organization (Krepis's `TenantPurgeModule`) and the project (`project.deleted`, `deletion.md`). Feedback is deleted with its task in Hephaestus; an erased person's feedback is kept without who gave it (`user.deleted`). |
| **Tenant data stays put** | Nothing learned in one organization is used in another (`learning.md`, Rules). |

## What an outcome holds

Kriterion's `task_outcomes`, one row per task:

| Field | From |
|---|---|
| `organizationId`, `projectId`, `taskId`, `topLevelTaskId`, `parentTaskId` | `task.created` |
| `agentId`, `agentVersionId`, `taskTemplateId`, `taskTemplateVersion` | `task.created` |
| `origin`: `person`, `automation`, `workflow`, `council`, `subtask`, `evaluation` | `task.created` (`requestedBy`, `automationId`, the parent) |
| `status`, `failureReason`, `finishedAt`, `durationSeconds` (created to final, without time paused on a budget or waiting for review) | `task.succeeded`, `task.failed`, `task.cancelled` |
| `cancelledBy`: a person, the system (an organization being deleted), a parent | `task.cancelled` |
| `verificationRounds`, `firstRoundPassed` | `task.verified` |
| `agentReviewRounds`, `agentReviewBlockingFindings` | `task.agent-reviewed` (`agent-reviews.md`) |
| `review`: `none`, `approved`, `approved_after_changes`, `rejected`; `changesRequested` (rounds) | `artifact.status-changed` of the primary artifact |
| `delivery`: `none`, `pull_request_open`, `merged`, `closed_unmerged` | the `pull_request` artifact's state (a new `artifact.delivery-changed`) |
| `judgeScore` (the mean of the latest judgement per `judge` criterion) | `judgement.recorded` (Kriterion's own) |
| `costUsd` | Pylon's usage of the task's own calls (`?taskId=&groupBy=task`, without its subtasks', so a tree isn't counted twice), read by Kriterion's `OutcomeCostCollector` a minute after the task finished (`OUTCOME_COST_INTERVAL_MS`, `OUTCOME_COST_SETTLE_MS`); a task without calls cost 0, one whose model has no price stays unknown; a retry's later end reads it again |
| `feedbackGood`, `feedbackBad` (counts) | `task.feedback-recorded` |
| `skills` (name and version, as pinned), `knowledge` (source, ID, version, `pinned` / `found` / `read`) | `task.outcome-recorded` (below) |
| `version`, `updatedAt` | each change |

## Measures

For a set of outcomes (an agent version, a week, a template, a project):

- **Success rate**: succeeded ÷ (succeeded + failed). Cancelled tasks don't count either way, except those cancelled because the agent ran out of steps or time (`failureReason`), which count as failures.
- **First-round pass rate**: of the tasks verified, those whose first round passed every check. The closest to "did it get it right the first time".
- **Accepted as delivered**: of the tasks a person reviewed, approved without changes requested.
- **Rejection rate**: of the tasks a person reviewed, rejected.
- **Merged**: of the tasks that opened a pull request, merged (once the pull request is closed or merged).
- **Mean judge score**, **mean verification rounds**, **cost per succeeded task**, **median duration**.
- **Rated good**: good ÷ (good + bad), with how many were rated at all (ratings are sparse and come from the unhappy more often: shown, never the headline).
- **Failures by reason** (`failureReason`), to tell an agent getting worse from a tool server going down (`infrastructure` failures are shown apart and left out of the success rate on the version comparison).

## Events

New, in `contracts/hephaestus.asyncapi.yaml` (`events.md`):

- `task.feedback-recorded` / `task.feedback-withdrawn`: `taskId`, `feedbackId`, `agentVersionId`, `rating` (and `previousRating` when it changed), the person as the actor; no comment. The feedback is the aggregate; the same rating again (a new comment) tells nothing.
- `artifact.delivery-changed`: `artifactId`, `taskId`, `kind` (`pull_request`), `state` (`open`, `merged`, `closed`), only when the state changed, from Proxenos's `git.pull-request.updated`.
- `task.outcome-recorded`: when a task reaches a final state, what only Hephaestus knows: the skill versions the agent read (`skill` tool calls) and the knowledge items it retrieved or had pinned (already recorded per execution for the task page), by ID and version, and the time it spent paused or waiting for review. IDs and numbers only. Built: in the same transaction as the final event, on an aggregate of its own (a retried task that ends again sends another); `executions`, `pausedSeconds` and `reviewWaitSeconds` (counted on the task as it leaves `paused` and `awaiting_review`), the pinned skills whose `skill` or `skill_read` calls the activity log has, by name and version, and the knowledge (pinned first, then what the knowledge tools returned, each item once at its latest version, `read` over `found`, at most 500).

New, in `contracts/kriterion.asyncapi.yaml`: `agent-version.regression-detected` (`agentId`, `agentVersionId`, `previousAgentVersionId`, the measure, both rates and their counts). Kerykes consumes it (a new notification type, `agent_regression`).

Kriterion binds the Hephaestus events above plus those it consumes already (`task.created`, `task.verified`, `task.succeeded`, `task.failed`, `task.cancelled`, `artifact.status-changed`, `task.agent-reviewed`). An event about a task whose `task.created` hasn't been seen yet is retried, as evaluations do (`TaskNotSeenYetError`). **The backfill** (built): a platform operator asks Hephaestus (`POST /v1/task-outcomes/announce`, `platform:manage`, optionally `?organizationId=`), which publishes `task.outcome-announced` for every finished task, oldest first: its whole outcome as Hephaestus knows it then (the task's IDs, origin and times, its final status and failure, verification rounds and the first one's result, agent reviews, people's decisions, the pull request's state, ratings, executions, waits, skills and knowledge). Replaying `task.created` would have reached every consumer; this event only Kriterion takes. Kriterion replaces what it folded with it and records when (`announced_at`): the counted events from before it are left out from then on, since it holds them, and those after still count; an announcement as new or older changes nothing, so it can be run again. The history then starts with what's already there rather than on the day this shipped. Not covered: who cancelled a task (not kept on it; a `task.cancelled` Kriterion had keeps it), and when its first round ran (taken as the task's creation, so no later round replaces it). A live event from after the announcement that Kriterion applied before the announcement arrived is overwritten by it (the next such event, or announcing again, sets it right).

## API (`contracts/kriterion.openapi.yaml`)

- `GET /v1/organizations/{org}/agent-outcomes/summary?agentId=&agentVersionId=&projectId=&taskTemplateId=&origin=&from=&to=&groupBy=` (`groupBy`: `agent_version`, `week`, `template`, `project`): the measures above per group, each rate with its count and interval.
- `GET /v1/organizations/{org}/agents/{agentId}/version-comparison?versionId=&againstVersionId=&sameTemplates=true`: two versions (by default the published one and the one before), each measure with **better**, **worse**, **no clear difference** or **too few to tell**, and the latest evaluation of each on the same suite version when there is one.
- `GET /v1/organizations/{org}/projects/{project}/agent-outcomes?…` (cursor-paginated): the outcomes themselves, for drilling into a measure (IDs and figures; Iris links each to its task).
- Project-scoped routes need `task:read` in the project; organization-wide ones `org:insights:read`, or `task:read` in the one `projectId` asked for.

Summaries are computed with SQL over `task_outcomes` (indexed by organization, agent version and finish time); at the scale of an organization's tasks over 400 days that's fast enough. Weekly rollups are an option if it isn't.

## Pages

- **Iris, an agent's Outcomes tab**: the weekly trend of success rate and first-round pass rate (a line per measure, versions marked where they were published, faded weeks with few tasks), the published version against the one before (the comparison above, its verdicts in words: "Version 7 succeeds more often than version 6: 84% (n = 112) against 71% (n = 140)"), the evaluations of each version on the same suite beside them, failures by reason, and the tasks behind any figure. A task page gets **Good** / **Bad** buttons and an optional comment.
- **Atlas, Agent quality** (`/agent-quality`): every active agent with its latest version's success rate and the trend over the last 12 weeks (a sparkline), sorted by what changed most; regressions detected and not yet followed by a new version first; versions with too few outcomes to tell marked. Linked to Iris's tab.
- Charts follow the design system and the dataviz rules when they're built (the `dataviz` skill): one measure per chart, counts on hover, no dual axes.

## What it can't tell you

- **Why** a version is better: outcomes show that and where (templates, failure reasons), not what in the instructions caused it.
- **Whether the work was hard**: a version that gets harder tasks looks worse. The same-templates comparison and evaluations are the guard; neither is perfect.
- **Quality nobody checks**: a task with no acceptance criteria, no review and no rating succeeds by default. The page says how many outcomes had no check beyond "it finished".

## Build order

1. **Signals in Hephaestus** (built): feedback (API, table, events, Iris's buttons), `artifact.delivery-changed`, `task.outcome-recorded` with the skills and knowledge used. Tests: Hephaestus e2e (`test/outcomes.e2e-spec.ts`, and the pull request's states in `repositories.int-spec.ts`).
2. **Outcomes in Kriterion** (built, `../kriterion/CLAUDE.md` Agent outcomes): `task_outcomes` folded from the events (idempotent, out of order), the summary and comparison API with intervals, `org:insights:read` in Krepis, retention, purges. Tests: Kriterion e2e with Hephaestus's events replayed (`test/outcomes.e2e-spec.ts`), the interval math on known values (`measures.spec.ts`). As built:
   - **Out of order without retries:** the first event about a task makes its row; it counts once `task.created` and a final event are in. Nothing waits for `task.created` (`TaskNotSeenYetError` is evaluations' only), so a task created before Kriterion subscribed is simply never counted.
   - **Origins** come from `task.created` as it is: `subtask`, `evaluation` (`requestedBy` `kriterion`), `automation` (`kairos`, workflows too) and `person`; `workflow` and `council` need an `origin` on `task.created` (open).
   - **Review** counts people's decisions on any of the task's drafts, not only the primary artifact's.
   - Built since: the backfill (Hephaestus's `task.outcome-announced`, above) and `costUsd` (Pylon's usage per task, `costedOutcomes`, `costUsd` and `costPerSucceededTaskUsd` among the measures; the cost per success on Iris's Outcomes page).
3. **Pages** (built): Iris's Outcomes page for an agent (`/orgs/{org}/agents/{agent}/outcomes`, linked from the agent's page: a page of its own, since the agent's page has no tabs) and Atlas's Agent quality page (`/agent-quality`), the charts in `@aether-os/design` (`TrendChart`, `Sparkline`, plain SVG), the browser suite opening both (without outcomes yet: it runs no tasks). Not yet: "the tasks behind any figure" across the organization (Kriterion lists a project's outcomes only, so the page lists a chosen project's).
4. **Regressions** (built): Kriterion's `RegressionMonitor` (every `REGRESSION_CHECK_INTERVAL_MS`, 15 minutes) compares the latest version of each agent whose outcomes changed with the version before it, across the organization and on the templates both ran when they ran 20 tasks each, as the comparison does; a version clearly worse on success rate or first-round pass rate is kept in `agent_version_regressions` (once per version and measure, any instance) and announced as `agent-version.regression-detected` (the figures, no names); the comparison returns the version's `regressions`. Kerykes's `agent_regression` tells the organization's owners and admins (`org:insights:read`), in the inbox and by email, linked to the agent's Outcomes page in Iris, which marks it; Atlas's Agent quality page puts such agents first until a newer version is published. Whoever published the version is among them, since only owners and admins may publish (`agent:publish`). Not yet: a regression on cost (the open question below).
5. **Later:** outcomes per skill version and knowledge item (what phase 4's extraction and evaluation start from, `skills.md`), councils' sessions, service accounts' ratings.

## Open questions

- Is 20 outcomes per version the right threshold for a verdict, and should an organization be able to raise it?
- Should a regression on cost alone (same success, more spend) be told too?
- Should outcomes of an agent working in several projects be compared across projects, or only within one (different repositories, different difficulty)?

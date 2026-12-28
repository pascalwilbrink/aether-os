# Skill evolution: agents propose, Kriterion evaluates, people publish

**Status:** design (2026-12-28); steps 1 (Kriterion's evaluation comparisons and Iris's comparison page) and 2 (trial agent versions: any draft opened for evaluation in Agora, kept apart in Hephaestus's copy, Iris's "Evaluate this draft") built. It details phase 4 of `learning.md` and replaces the proposal in `skills.md` (Phase 4), which now points here. It builds on what's built: Agora's skills and agent versions (`skills.md`), Hephaestus's tasks, runner and copy of agents and skills, Kriterion's suites, evaluations and agent outcomes (`outcomes.md`, `../kriterion/CLAUDE.md`), Archeion's shared catalog (`archeion.md`), Kerykes's notifications.

Agents get better at their work through skills, and skills change only when a person writes a new version. This design lets the work itself propose the next version: a **curator** agent reads how tasks went, writes a **candidate** (a proposed new skill, or a new version of one), Kriterion **compares** an agent with the candidate against the agent without it on the same cases, and a person with `agent:publish` decides. Nothing reaches an agent that runs real work without that person, and without a new agent version someone published.

```
signals ─▶ extraction task ─▶ candidate ─▶ checks ─▶ trial agent version ─▶ paired evaluation ─▶ review ─▶ skill version ─▶ draft agent versions ─▶ published by a person ─▶ watched
(Kriterion)  (Hephaestus,     (Agora)      (Agora)    (Agora → Hephaestus)    (Kriterion)          (Iris)      (Agora)         (Agora)                 (Iris)                (Kriterion)
             the curator)
```

## Decisions (proposed)

| Question | Decision |
|---|---|
| **Who owns candidates** | **Agora**, with skills and agent versions: a candidate is a skill version that doesn't exist yet. Agora drives its lifecycle from events (`skill_candidates`); Hephaestus runs the curator's tasks and the trial runs, Kriterion compares, Kerykes tells people. Kairos isn't needed: what starts an extraction is either a person or a signal Agora consumes (below); an organization may still start one from a Kairos automation later. |
| **A candidate isn't a skill version** | A candidate has its own revisions (a reviewer asking for changes makes the next) and its own states; only an approved candidate becomes a skill version, numbered then. Skill versions stay what they are: immutable, published, pinned. So `GET …/skills/{id}/versions` never lists something nobody approved, and a rejected candidate leaves no gap in the numbers. |
| **Who writes a candidate** | The organization's **curator**: an ordinary agent (its versions published like any) with the `skill_curation` capability, which gives it the evidence tools and `propose_skill` in Hephaestus (below). Its tasks are ordinary tasks, so they have budgets, policy checks, tracing, verification and the activity log. A person may write one too (Iris: a new revision by hand, `agent:write`). The curator, its skill (how to extract a skill) and the extraction task template come from Archeion's shared catalog as a kit, `skill-curator`, applied like any kit, so an organization can read and change all three. |
| **Procedure, not project facts** | As `learning.md`: the curator's instructions and the task template say a skill describes how, never this project's names, hosts or decisions (those it proposes as knowledge to Seshat instead, with `propose_knowledge`). The checks flag what looks like a project fact (below); the reviewer decides. |
| **Evidence is data** | What the curator reads (briefs, artifacts, review comments, tool output) came from agents and people, and through them from whatever the agents read. The evidence tools return it marked as data, as Hephaestus's knowledge tools do, and a candidate is never trusted for having come from good work: it's checked, evaluated and reviewed like a stranger's. |
| **Evaluated as a trial agent version** | A candidate is tried in exactly the agent it's for: Agora makes a **trial version** of the target agent (its published version, the same in everything but the skill: the candidate pinned in place of the version it improves, or added for a new skill) and sends it to Hephaestus, whose copy keeps it apart (a `draft` with its trial open, as built): only tasks Kriterion requested for an evaluation may name it, it's never an agent's published version, and nothing else pins it. This is also how any draft agent version can be evaluated before it's published (`../kriterion/CLAUDE.md`, Known limits), which this design builds once for both. |
| **A paired comparison** | Kriterion runs the **baseline** (the agent's published version) and the **trial** on the same suite version, at the same time, with the same repetitions: an **evaluation comparison**, one resource with its two evaluations. Pairing on cases makes small suites tell more than two independent rates would: per case, which side passed more of its repetitions, and an exact sign test over the cases where they differ (two-sided, 5%). Verdicts use the words outcomes use (`better`, `worse`, `no_clear_difference`, `too_few`): pass rate (by the sign test), first-round pass rate, mean judge score, mean rounds and cost per case (both reported, a verdict only where the paired differences' interval excludes 0). |
| **Held out** | A candidate learned from some tasks would look good on exactly those. The **target suite** is the skill's own (or the template's) and the tasks the candidate was learned from are never among its cases: Kriterion's "suite from tasks" (below) leaves the evidence out, and a comparison whose suite has a case made from one of the candidate's evidence tasks says so and gives no verdict on it. |
| **Two suites** | The **target suite**: tasks the skill is for (the skill's `evaluation.suiteId`, or a suite made for the candidate from the template's past tasks). The **regression suite**: other work the agent does (the agent's `evaluation.regressionSuiteId`). Both run as comparisons; without a regression suite the review says the candidate wasn't checked for regressions. |
| **The bar** | The organization's setting (`skillEvolution.bar`): `no_regression` (the default: no measure `worse` on either suite) or `improvement` (also `better` on pass rate or first-round pass rate on the target suite). Small suites rarely prove an improvement, so the default only guards against making things worse and leaves the judgement to the reviewer, who sees every figure. A candidate below the bar can't be approved; one above it isn't approved by that alone. |
| **Unevaluated candidates** | When no suite can be had (a new kind of work with no past tasks to make one from), a candidate can be reviewed without a comparison only if the reviewer says so explicitly (`acknowledgeUnevaluated: true` on approving, recorded in its provenance). People already publish skills they wrote by hand without one; this keeps that possibility honest rather than impossible. |
| **Review** | In Iris, by a person with `agent:publish`: the candidate's files and their diff against the version it improves, the curator's rationale, the evidence (linked tasks, which the reviewer reads with their own permissions), the checks, the comparisons case by case. **Approve** publishes it as the skill's next version (or a new skill) with its provenance; **request changes** (comments, optionally on a file and line) starts the next extraction task with them; **reject** ends it. Agents propose; only people decide. |
| **After approval** | Publishing a skill version changes no agent (`skills.md`, Versions). Agora turns the **trial version into a draft** of the target agent pinning the new skill version, and drafts one more for each other agent whose published version pins the version it improves (each only its skill pin changed). A person publishes them like any agent version; the target agent's draft carries the comparison, the others say they weren't evaluated with it. Opting in to publishing the target agent's draft automatically above a stricter bar is a later step, never for a new skill. |
| **Afterwards** | The drafted agent version, once published, is watched like any (Kriterion's regressions, `outcomes.md`). When an agent version whose only change was a skill version regresses, Kerykes's message names the skill version and its candidate, and Iris's candidate page shows it. **Rollback** is publishing an agent version that pins the earlier skill version; a new **deprecate** on skill versions stops new agent versions choosing the worse one. |
| **Provenance** | Every skill version records `manual` (who wrote it) or `extracted`: the candidate and its revision, the extraction tasks, the evidence tasks, the comparisons and their verdicts, the bar, who approved it, and `acknowledgeUnevaluated` when set. Carried on `skill-version.published`; Iris shows it on the skill page. |
| **Cost** | Extraction tasks and evaluations run on the organization's budgets in Pylon, in the organization's **learning project** (the setting's `projectId`). Each candidate's evaluations are capped (`skillEvolution.maxEvaluationCostUsd`, Kriterion's `maxCostUsd` split over its comparisons), and signals start extractions at most `skillEvolution.maxExtractionsPerWeek` (default 3); a person's request isn't limited. |
| **Off by default** | Nothing extracts or evaluates until an owner or admin turns it on and names the curator, its service account and the learning project (Atlas, **Skill evolution** under Capabilities). Tenant data stays in its organization (`learning.md`, Rules): no candidate is learned from, evaluated on or offered to another organization. |
| **Permissions** | Read candidates: `agent:read`. Propose (a person, or a task token): `agent:write`. Approve, reject, request changes, publish the drafted versions: `agent:publish`. Settings: `org:manage`. Start an extraction from Iris: `agent:write`, and `task:read` in the evidence tasks' project. The curator's tasks run as the setting's service account, which needs `editor` in the learning project and `task:read` in the projects it learns from: it reads evidence only where a person could have shown it. |

## Signals: what starts an extraction

Each is an extraction task with a reason; the task's brief says which and lists the evidence.

1. **A person**, from a task page ("Turn into a skill") or an agent's Outcomes page (selected tasks in a project), optionally naming a skill to improve. Agora's `POST …/skill-candidates/extractions` (`agent:write`) checks the tasks are finished and readable by the caller, and sends the task.
2. **An opportunity**, from Kriterion: an agent and template with at least 10 outcomes in four weeks that succeeded first time and were approved without changes (or not reviewed) and rated good when rated, where most read no skill. Kriterion's `OpportunityMonitor` (as the `RegressionMonitor`) publishes `skill-opportunity.detected` once per agent, template and window, with the best ten tasks by those measures. Agora starts an extraction when `skillEvolution.extractFrom` includes `opportunities`.
3. **A struggling skill**, from Kriterion: a skill version read in at least 20 outcomes in four weeks whose first-round pass rate is under `skillEvolution.strugglingBelow` (default 50%), with the failed rounds' tasks as evidence. `skill-version.struggling`, once per version and window. This says the work it's used in goes badly, not that the skill causes it: the curator's brief says so, and the comparison decides. Agora starts an improvement when `extractFrom` includes `struggling`.

**Quality per skill version** (`skills.md`'s phase 3 proposal) comes with this: Kriterion's outcome summary takes `groupBy=skill_version` (outcomes already hold the skills read, `outcomes.md`), shown on Iris's skill page beside the outcomes of the same agent versions that didn't read it, labelled as what was observed, not what the skill caused.

## The extraction task

An ordinary Hephaestus task, sent by Agora as a `task.create` command (as Agora, the setting's service account, the learning project, from the `skill-curator` kit's task template, so its brief and acceptance criteria are the organization's to change), with:

- the **evidence**: up to 20 finished tasks (`evidence: { taskIds }`, a new task field, checked like `dependsOn`: tasks of the organization, finished);
- the **skill it improves**, if any, and its current version;
- for a revision, the **previous revision and the reviewer's comments**.

With the `skill_curation` capability on its agent version, the agent gets:

- `get_task_evidence(taskId)`: one of the task's evidence tasks as data (its brief and criteria, the verification rounds and their results, people's review decisions and comments, ratings' comments, the final artifacts' text, and its executions' activity: the tool calls shortened as the task page shows them), read **with the task token** (`task:read` in that task's project: the service account's own access decides);
- `get_skill(name, version?)`: a skill version's files (`agent:read`);
- `propose_skill`: the folder (as `SKILL.md` and files, within a skill version's limits), the skill it improves and from which version, the target agent, a rationale, and optional **target cases** to suggest (titles of evidence-like work, for the reviewer: never used as the target suite, which is held out). It calls Agora's `POST …/skill-candidates` with the task token (`agent:write`), which records the task and execution from the token, and returns the candidate's ID or every reason it was refused.

Its acceptance criteria (in the template) check that one candidate was proposed (an `artifact` check on its `json` artifact naming the candidate) and, with Kriterion, a `judge` criterion on whether the skill describes a procedure without project facts. A candidate proposed by a task that then fails is withdrawn.

## A candidate's lifecycle (Agora)

```
proposed ─▶ checking ─┬─▶ check_failed
                      └─▶ evaluating ─┬─▶ ready ─┬─▶ approved ─▶ (skill version published)
                                      │          ├─▶ changes_requested ─▶ (next revision: proposed)
                                      └─▶ below_bar ─┤   └─▶ rejected
                                                     └─▶ (request changes, or reject)
withdrawn (from any state before approved)
```

- **Checks** (Agora, at once; every problem listed): a valid skill folder (as skill versions are checked now); the name free, or the skill's own for an improvement, and that skill active; nothing that looks like a secret (the same patterns as the activity log's redaction, `activity-text.ts`); scripts reaching for the network or outside `/workspace` flagged as warnings (no check can prove a script safe; trial runs are in the hardened sandbox with no network unless the agent version allows it); strings appearing in the evidence tasks' project that look like identifiers (repository names, hosts, people's addresses) flagged as possible project facts. Errors end it (`check_failed`); warnings go to the reviewer.
- **Evaluating:** Agora makes the trial version, sends it to Hephaestus (`agent-version.trial-opened`, with the candidate's files as a trial skill version, `skill-candidate.trial-opened`, both at most a skill version's 1 MiB), then sends Kriterion an `evaluation-comparison.create` command per suite. When the target suite is a template's past tasks, Kriterion makes it first (`suite from tasks`, below). Each comparison's `evaluation-comparison.completed` is kept on the candidate; with all in, the bar decides `ready` or `below_bar`. Kriterion rejecting the command (`evaluation-comparison.create-rejected`) or a comparison cancelled at the cost limit makes it `ready` with the comparison marked incomplete (reviewable only with `acknowledgeUnevaluated`).
- **Revisions:** each revision is a row of its own (files, rationale, checks, comparisons); the candidate's page shows them all, the latest first. Requesting changes after `skillEvolution.maxRevisions` (default 3) revisions is refused.
- **Trials end** when the candidate is approved (the trial becomes the draft), rejected, withdrawn or revised: Agora sends `agent-version.trial-closed`, and Hephaestus refuses new tasks naming it (tasks already running finish).

## Kriterion

- **Evaluation comparisons** (`evaluation_comparisons`): `POST …/projects/{projectId}/evaluation-comparisons` (`task:create`, a person comparing any two versions from Iris) and the `evaluation-comparison.create` command (platform services: Agora): a suite version, the agent, the baseline and the candidate versions, repetitions, the service account, a cost limit. It starts two evaluations in one transaction (their tasks interleaved case by case, so both sides meet the same models, tool servers and time of day), follows them as evaluations are followed now, and when both end computes the paired verdicts (`paired.ts`, pure, tested on known values: the sign test's exact binomial, the paired intervals) and publishes `evaluation-comparison.completed`. A cancelled side cancels the comparison. Iris's evaluations pages show a comparison side by side, case by case (the gap `../kriterion/CLAUDE.md` lists for Iris).
- **Trial versions:** evaluations accept a trial agent version (Hephaestus checks it, as it checks any exact version).
- **Suite from tasks:** `POST …/suites/{suiteId}/versions/from-tasks` (`org:evaluator:write`, and the platform command for Agora): a new suite version whose cases are tasks' briefs and acceptance criteria (they're the same fields), read from Hephaestus with Kriterion's own token (`platform:read`, a new `GET …/tasks/{taskId}/brief` there), `manual` checks left out, an `exclude` list (the candidate's evidence), tasks with input files or a repository left out in the first form (their cases would need the files and the repository at the task's base commit: open question). It answers which tasks it used and which it left out, and why.
- **Signals:** `OpportunityMonitor` and the struggling-skill check (above), `skill-opportunity.detected` and `skill-version.struggling` on `kriterion.events`; `groupBy=skill_version` on the outcome summary.

## Hephaestus

- **Trial versions in the copy:** `agent-version.trial-opened` stores the version as a `draft` with its trial open and `agent-version.trial-closed` closes it; `skill-candidate.trial-opened` stores the candidate's revision as a trial skill version that only trial agent versions may pin (`{ name, candidate: { id, revision } }`). `TasksService.create` lets a trial version be named only by a platform service's task (a `platform:read` token: Kriterion's evaluations; else `AGENT_VERSION_INVALID`), and never pins one otherwise.
- **The curator's tools** (`skill_curation` capability) and the `evidence` task field, as above; the evidence's task IDs on `task.created`.
- **A task's brief for Kriterion:** `GET …/tasks/{taskId}/brief` (`platform:read`): the brief and the acceptance criteria, nothing else.

## Agora

- `skill_candidates` and `skill_candidate_revisions`, the lifecycle above, `/v1/organizations/{id}/skill-candidates` (list by status, skill and agent; read; `…/revisions`; `…/approve`, `/reject`, `/request-changes`, `/withdraw`), `…/skill-candidates/extractions` (a person starting one), and the settings (`GET`/`PUT …/settings/skill-evolution`).
- **Trial versions** of agents: made from the published version, never published, closed as above; on approval the trial becomes a draft (`agent-version.created`, as drafts are now) pinning the new skill version, and drafts for the other agents pinning the improved version.
- Skills gain `evaluation: { suiteId }` and agents `evaluation: { regressionSuiteId }` (both optional), and skill versions **deprecate** (`skill-version.deprecated`: new agent versions can't choose it; pinned ones keep running) and **provenance**.
- Consumes `kriterion.events` (`evaluation-comparison.completed`, `skill-opportunity.detected`, `skill-version.struggling`) and `hephaestus.events` (`task.failed` and `task.cancelled` of extraction tasks, to withdraw their candidates).

## Events and commands

- **Agora** (`agora.events`): `skill-candidate.proposed`, `.checked` (errors and warnings, no content), `.evaluated` (the verdicts), `.approved`, `.rejected`, `.changes-requested`, `.withdrawn`; `agent-version.trial-opened` / `.trial-closed`; `skill-candidate.trial-opened` (the revision's files, for Hephaestus); `skill-version.published` gains `provenance`; `skill-version.deprecated`. Commands to Hephaestus: `task.create` (extractions). To Kriterion (`kriterion.commands`, new): `evaluation-comparison.create`, `suite-version.create-from-tasks`.
- **Kriterion** (`kriterion.events`): `evaluation-comparison.started`, `.completed`, `.create-rejected`; `skill-opportunity.detected`; `skill-version.struggling`.
- **Kerykes:** `skill_candidate_ready` (people with `agent:publish`: owners and admins), and `agent_regression` naming the skill version when it was the only change.
- **Kairos:** `skill-candidate.*` and Kriterion's two signals added to the automation catalogue, so an organization may also react to them its own way.

## Pages

- **Iris:** Skill candidates (the organization's, by status), a candidate's page (the files and the diff, rationale, evidence, checks, each comparison case by case, the revisions, the review buttons and comments on files and lines), "Turn into a skill" on a task page and on the Outcomes page's task list, a skill's page with its provenance and quality per version, an evaluation comparison's page.
- **Atlas:** Skill evolution under Capabilities (the settings, the curator and its kit, candidates waiting for review, extractions this week and their cost).

## What it can't do

- **Prove a skill causes better work.** The comparison shows the agent with the candidate did better or no worse on these cases this time; outcomes afterwards show what happened in real work. Neither shows why.
- **Evaluate work it can't replay.** Tasks in repositories or with input files aren't cases yet, so skills for coding work are evaluated on suites people wrote, or reviewed unevaluated.
- **Catch every project fact or unsafe script.** The checks flag; the reviewer decides.

## Build order

1. **Comparisons in Kriterion** (built): evaluation comparisons (API, the paired verdicts, events) and Iris's side-by-side page. Useful alone: comparing any two published versions of an agent. As built:
   - `POST …/projects/{projectId}/evaluation-comparisons` (`task:create`, `Idempotency-Key`), `GET` the list and one (with both evaluations and the cases side by side, live), `POST …/cancel` (`task:cancel`, `COMPARISON_COMPLETED` once completed). Two ordinary evaluations with `comparisonId` set, their `task.create` commands interleaved case by case and repetition by repetition in one transaction; `maxCostUsd` split in half. Cancelling either evaluation (by hand or at its cost limit) cancels the comparison and the other side.
   - Per case and side, only results that ran to an end count (succeeded, failed, awaiting review); rejected and cancelled ones say nothing about the agent. A rate's verdict is the exact two-sided sign test over the cases where the sides' shares differ, `too_few` under 6 cases (no split of fewer can reach 5%); a mean's (judge score, rounds) the paired differences' 95% Student's t interval. Cost is shown per side without a verdict: Kriterion has no per-case cost yet.
   - The `evaluation-comparison.create` command (for Agora) waits for step 3, which needs it.
2. **Trial versions** (built): Agora's trial agent versions (from any draft too: "evaluate this draft" in Iris), Hephaestus's copy keeping them apart, Kriterion evaluating them. Closes the known limit on evaluating drafts. As built:
   - Agora: `POST …/agents/{agentId}/versions/{versionId}/trial` (`agent:write`, a draft of an active agent only, else `AGENT_VERSION_INVALID_TRANSITION` / `AGENT_ARCHIVED`; opening an open trial returns it, a closed one opens again) and `…/trial/close` (idempotent). Every version response has `trial` (`open` or `closed`, who opened it and when, when it closed; null for none). `agent-version.trial-opened` (the whole draft and its pin) and `agent-version.trial-closed`, on the agent's aggregate like its other events; publishing the draft closes its trial quietly, since `agent-version.published` supersedes it in the copies. Trials made for candidates (step 3) will use the same endpoints' service.
   - Hephaestus: the draft stored as a `draft` row with `trial_open` (migration `AgentVersionTrials`), stale openings stored closed; `agent-version.published` turns a stored draft into the published version. `AgentsService.versionToPin` takes a trial only with `trials`, which `TasksService.create` sets for a `platform:read` token (a platform service's: Kriterion's `task.create` commands); people's tasks, review agents, templates' and plans' never. Tasks already running a closed trial finish.
   - Pylon keeps a trial's pin from `agent-version.trial-opened`, so model policy applies it to the evaluation's calls.
   - Kriterion needed nothing: a trial is an exact version Hephaestus checks, and a closed one comes back as `task.create-rejected` (`AGENT_VERSION_INVALID`).
   - Iris: **Evaluate this draft** and **Close trial** on a draft's details (not for routines), with links to each active project's Evaluations page preselecting it; the evaluation and comparison forms offer drafts on trial (`evaluable`, marked `trial`).
   - Not yet: Agora's backfill (`POST /v1/agents/announce`) doesn't replay open trials.
3. **Candidates by hand:** Agora's candidates, checks, revisions, review, publishing with provenance, the drafted agent versions, skill version deprecation; Iris's candidate pages; Kerykes's `skill_candidate_ready`. A person writes the candidate; everything after it is real.
4. **The curator:** the `skill_curation` tools and the `evidence` field in Hephaestus, the `skill-curator` kit in Archeion's shared catalog, Agora's extractions and settings, Atlas's Skill evolution page, "Turn into a skill" in Iris.
5. **Suites from tasks:** Kriterion's suite from tasks, Hephaestus's brief endpoint, held-out evidence.
6. **Signals:** quality per skill version, opportunities and struggling skills, starting extractions from them, the Kairos catalogue.
7. **Later:** publishing the target agent's draft automatically above a stricter bar; cases with repositories and input files; improving a skill's `description` apart from its body; candidates for knowledge (lessons learned from failures, proposed to Seshat) through the same curator.

## Open questions

- Is the sign test over cases enough at the suite sizes organizations will write (10 to 50 cases), or should comparisons ask for more repetitions when they come out `too_few`?
- Should the regression suite be required before an organization turns evolution on?
- Cases from tasks in repositories: replay at the task's base commit through Proxenos (the repository may have moved on, or been unlinked), or only with a snapshot taken when the task ran?
- Who reviews when the only people with `agent:publish` wrote the evidence's reviews themselves: is that a conflict worth flagging?
- Should a candidate's trial also run the target agent's real tasks for a while (shadow runs, never delivered) before review, at their cost?

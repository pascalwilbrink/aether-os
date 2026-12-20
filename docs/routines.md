# Claude Code routines

A person runs their own tasks with Claude Code on their own Claude subscription (Pro, Max, …): Hephaestus hands the task to one of the person's **routines** (Claude Code's cloud scheduled tasks, started over HTTP) instead of running Mastra, and takes the result back into the task as usual: checks, reviews, delivery, Iris.

Status: **proposal** (2026-12-20). Nothing built. Routines are a research preview at Anthropic: their API, limits and behaviour may change.

## Why

Hephaestus's own runtime (Mastra, `hephaestus/CLAUDE.md`) pays per token through Pylon with an organization's API keys. A person who already pays for a Claude subscription wants their own work done with it, by Claude Code itself.

A subscription is for one person's use of Anthropic's own products: Anthropic doesn't allow claude.ai login in other products built on its Agent SDK unless it approved them. So Aether-os never holds a subscription's login, nor runs Claude Code with it in its own sandboxes. A routine is the real Claude Code, in Anthropic's cloud, under the person's account, started by the person's own tools, which is how Anthropic describes its API trigger (CI jobs, alerting, internal tools). That keeps it personal use, as long as only that person's work goes through it (Who may use it).

## What a routine is (Anthropic's side)

As documented on 2026-12-20 (`code.claude.com/docs/en/routines`, `platform.claude.com/docs/en/api/claude-code/routines-fire`):

| Topic | What it does |
|---|---|
| **A routine** | A saved prompt, the person's GitHub repositories, their claude.ai connectors and a cloud environment (network, variables, setup script). Each run is a full Claude Code session at claude.ai/code, in auto mode. |
| **Plans and usage** | Pro, Max, Ultra, Team, Enterprise. Runs count against the subscription's usage like any session; once it's used up, runs are refused. |
| **Starting one** | `POST https://api.anthropic.com/v1/claude_code/routines/{routineId}/fire`, `Authorization: Bearer <the routine's token>`, `anthropic-version`, body `{"text": "…"}` (at most 65,536 characters, given to the run marked as untrusted: the routine's own prompt must tell Claude to act on it). Answers at once with `claude_code_session_id` and `claude_code_session_url`. |
| **Tokens** | One per routine, made in the web UI and shown once; a new one revokes the old. |
| **Limits** | 30 starts an hour per routine, 100 API starts an hour per account (`429` with `Retry-After`). |
| **Not there** | No idempotency key (a retried request is a second run), no way to cancel a run, no status or result API, no webhook when it ends. |
| **Repositories** | Cloned at each run; Claude pushes to branches and acts on GitHub as the person. |

## How it works

```
Hephaestus                         Anthropic (the person's routine)       GitHub
  task starts ─ record run ─ fire ──▶ session runs Claude Code
  task page links the session          │ commits, pushes ───────────────▶ task tree's branch
  waits (heartbeats)                   │ reports ──▶ callback, or result commit on the branch
  ◀── report / result found ───────────┘
  fetch the branch (Proxenos) → checks → review → delivery (pull request) as today
```

| Topic | Decision |
|---|---|
| **The agent version** | `runtime.engine: mastra \| routine` (default `mastra`), and for `routine`, `runtime.routine: { routineId, credentialPath, ownerUserId }`. No model, tools or skills: Agora refuses them on a routine version and skips their checks. The rest (instructions, step limits) doesn't apply either; the routine's own prompt and environment are the person's, in claude.ai. |
| **The token** | In OpenBao under `users/{sub}/claude-routines/{routineId}`, put there through Hephaestus (a form in Iris, like provider keys); never in the agent version or a database. A `401` fails the task `routine_unauthorized`, never retried: the token was revoked or replaced. |
| **Who may use it** | Only its owner's work: a task created by `ownerUserId`, or by an automation or workflow that person created, or a subtask of such a task. Hephaestus refuses any other task when it's created (`AGENT_ROUTINE_NOT_OWNER`). Ergon's assignments to the agent go through the same rule (Kairos creates the task). |
| **Starting it once** | Before firing, the execution writes a `routine_runs` row (execution, session, status, a hashed one-time report token) in its own transaction. An execution whose row already has a session never fires again; a firing whose answer was lost (timeout after sending) fails the execution `routine_unknown` instead of firing twice. |
| **What it sends** | The brief, the acceptance criteria, pinned knowledge, the repository and the task tree's branch (`docs/git.md`), the earlier failed checks or review findings on a follow-up, and how to report. The text goes through APS input checks first (`docs/policies.md`), like a model's input; too long for 65,536 characters fails the task `routine_input_too_long`. |
| **While it runs** | The session's URL goes on the execution and the activity log, so Iris's task page links the live session. The execution waits by polling its own row (any Hephaestus instance can receive the report), with heartbeats, until a report or the version's timeout (`runtime.timeoutMinutes`, default 60). |
| **Cancelling** | Anthropic can't stop the session. The row is marked cancelled, a late report is ignored, and the task page says the session may still be running. |
| **Reporting: callback** | When Aether-os is reachable from the internet: the run posts `{ outcome, summary, artifacts }` to `POST /v1/routine-runs/{id}/report` with its one-time token (refused after the first use, after the timeout, or once cancelled). Artifacts go through the execution's `ArtifactSink` (text and json, within its limits) and APS output checks. The person allows Aether-os's host in the routine's cloud environment. |
| **Reporting: the branch** | Works on localhost: the run's last commit on the branch adds `.aether/result.json` (the same shape). Hephaestus asks Proxenos for the branch's head every 30 seconds (outbound only, no webhooks needed), reads the file, and removes it with a commit of its own before delivery. Used when there's no callback, or as a fallback. |
| **Code** | However it reports, Hephaestus fetches the branch through Proxenos with its task-scoped token and treats the new commits like a sandbox's: checks, review, then delivery opens or updates the pull request as today. The routine only pushes; it never opens the pull request itself. |
| **Checks and reviews** | As for any task (`docs/tasks.md`, `docs/agent-reviews.md`): `command` checks in Hephaestus's own sandbox on the fetched commits. What fails goes back as a follow-up run of the routine, counted against the same limits as a Mastra run's. |
| **Limits** | A routine agent's `concurrencyLimit` defaults to 1. Hephaestus starts a routine at most 30 times an hour; a `429` waits `Retry-After` and doesn't count as a failed attempt. |
| **Costs** | Nothing goes through Pylon, so no metering and no budgets: the subscription's limits replace them. Iris says so on the agent and the task. |
| **Policies** | APS checks the input Hephaestus sends and the artifacts that come back. Tool calls inside the session aren't checked (they're Claude Code's, under the routine's permissions): Iris says so on the agent's page, and an organization's policy can forbid routine agents (`aether.runtime.engine` in OPA's input). |

### What the routine's own prompt says

The person writes it once in claude.ai; Iris shows a template:

> You run tasks from my Aether-os. The `routine-fire-payload` is the task: do it in the named repository, commit to the named branch and push. When you're done, report as the payload says (the callback, or `.aether/result.json` as the last commit). Never push to another branch.

## What changes where

| Where | Change |
|---|---|
| `contracts/` | Agora and Hephaestus: the engine and routine fields on agent versions; Hephaestus: the routine credential and the report endpoint; the new failure reasons and error code. |
| **Agora** | The fields and their checks; events carry them to Hephaestus's copy. |
| **Hephaestus** | The credential (OpenBao), the ownership rule at task creation, `RoutineAgentRuntime` beside Mastra's (chosen per version), `routine_runs`, the report endpoint, the branch path, the `429` and hourly limit. Tested against a fake routine API, like the Docker Sandboxes driver. |
| **Iris** | The engine on the agent version form, the token form, the prompt template, the session link and "runs in Claude Code" on the task page. |
| **Themis** | `aether.runtime.engine` in the input documented, so an organization can forbid it. |

## Open questions

- **Anthropic's terms.** The docs describe the API trigger for one's own tools and don't speak of other platforms. Aether-os starting one person's routine for that person's own tasks reads as that; anything wider (an organization's agents on someone's subscription) is out until Anthropic says otherwise.
- **The callback's host.** Only once Aether-os is deployed somewhere reachable (`docs/missing.md`, Deployment); until then the branch path.
- **Non-code tasks without a callback.** The branch path needs a repository; a task without one needs the callback.
- **Results back from Anthropic.** If routines get a status API or a webhook, it replaces the polling and the result file.

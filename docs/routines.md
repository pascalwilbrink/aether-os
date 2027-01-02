# Claude Code routines

A person runs their own tasks with Claude Code on their own Claude subscription (Pro, Max, …): Hephaestus hands the task to one of the person's **routines** (Claude Code's cloud scheduled tasks, started over HTTP) instead of running Mastra, and takes the result back into the task as usual: checks, reviews, delivery, Iris.

Status: **built** (2026-12-20, finished 2026-12-28): Agora's routine versions, Hephaestus's routine runtime, tokens and reports, APS on what's sent and the report, `command` checks in a sandbox of Hephaestus's, automations' tasks for the owner, Iris's pages (the engine and the policy pin on the agent version form, the owner's token and the routine's prompt on the agent's page, "Runs in Claude Code" with the session and the cost note on the task page), unit tests against fakes and integration tests against Postgres (`test/routines.e2e-spec.ts`); not tried against a live routine (Not yet, below). Routines are a research preview at Anthropic: their API, limits and behaviour may change.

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
| **The agent version** | `runtime.engine: mastra \| routine` (default `mastra`), and for `routine`, `runtime.routine: { routineId, ownerUserId }` (`routineProblems` in Agora, `AGENT_RUNTIME_INVALID`). Only its owner creates one: `ownerUserId` must be the author, a user. No enabled tools or skills and no sandbox of its own (`sandboxRequired`); it may pin an agent policy set (`policySetVersionId`, checked on what's sent and its report, Policies below) and set `sandboxImage`, `sandboxMemoryMb`, `sandboxWorkspaceMb` and `networkAccess` for the sandbox its `command` checks run in. Agora asks Themis about the pin and Hephaestus about the runtime (`AgentVersionChoices.routine`), but not Pylon: its `model` is neither checked nor used. Its instructions and step limits don't apply either: the routine's own prompt and environment are the person's, in claude.ai. |
| **The token** | In OpenBao under `users/{sub}/claude-routines/{routineId}` (`{ value, hint, updatedAt }`), through `GET`, `PUT` and `DELETE /v1/organizations/{organizationId}/routine-credentials/{routineId}` in Hephaestus (`RoutineCredentials`: `org:read` and a user's own token, never a session's; only the last four characters come back); never in the agent version or a database. No token, or Anthropic's `401` or `403`, fails the task `access_denied`, never retried: the token was revoked or replaced. |
| **Who may use it** | Only its owner's work: a task its owner asked for (`requestedBy`), or a task in a tree whose top-level task its owner asked for (a plan's subtasks). Hephaestus refuses any other task when it's created (`AGENT_ROUTINE_NOT_OWNER`, `TasksService.assertRoutineOwner`); a routine agent can't be a task's reviewing agent or hold a session (`AGENT_ROUTINE_UNSUPPORTED`). **Automations:** a platform service may ask for a task on someone's behalf (`onBehalfOf` on `CreateTaskRequest` and `task.create`, a Pistis user ID; only a `service` caller, else `403`; kept on the task, `tasks.on_behalf_of`, migration `TaskOnBehalfOf`), and Kairos sends its automation's creator (`createdBy`) with every task it starts, Ergon's assignments included: an automation its owner made runs on their routine, anyone else's is refused (`task.create-rejected` `AGENT_ROUTINE_NOT_OWNER`). A tree's top-level task asked for on the owner's behalf counts as theirs. |
| **Starting it once** | Before firing, the execution writes a `routine_runs` row (execution, `round` within it, routine, status `starting` → `running` → `reported`, or `failed` / `cancelled`, the session, the branch's head, a SHA-256 of the one-time report token, the report; migration `RoutineRuns`). A start whose answer was lost (no answer, a timeout after sending) fails the execution without retrying (`infrastructure`, "it may be running: see claude.ai/code") instead of starting it twice. |
| **What it sends** | `routineText` (`routine-prompt.ts`): the brief (`briefOf`, with the acceptance criteria), pinned knowledge, the earlier failed checks, review findings and reviewers' comments on a follow-up, the repository and the task tree's branch (`docs/git.md`), and how to report. Over 65,536 characters, the knowledge is left out first, then the feedback; a brief too long by itself fails the execution without retrying. |
| **Inputs** | (2027-01-01) A routine has no sandbox of Hephaestus's to copy into, so it's told where its inputs are. Input artifacts (`docs/tasks.md`, Inputs from dependencies): a `text`, `json` or `task_plan` one's content in what it's sent, as `<input-artifact>` blocks marked as data (shared evenly within the 65,536 characters, cut short where needed, before knowledge and feedback are dropped), a pull request's branch and URL. Files (input files, and `file` input artifacts): each described (Loculus's name, type and size, at most `TASK_FILE_MAX_BYTES`), recorded on the run (`routine_runs.input_file_ids`) and listed with a `curl` line to download it from `GET /v1/routine-runs/{id}/inputs/{fileId}` with the run's report token. That route (`@Public`, rate-limited on refusals) answers a `302` to a fresh Loculus download (asked for with a 5-minute task token), so a link never expires before the routine uses it; a wrong token is `401`, a file the run wasn't given `404`, a run that reported, ended or was cancelled `409 ROUTINE_RUN_CLOSED`. curl drops the token on the redirect to the storage's host. Files need `ROUTINES_CALLBACK_URL`: without it, a task with files fails without retrying. |
| **While it runs** | The session's URL goes in the execution's activity log ("Claude Code routine started"), which Iris's task page shows live. The execution waits by reading its own row every 5 seconds (any Hephaestus instance can receive the report), with heartbeats, until a report or the run's deadline (`RUNNER_RUN_TIMEOUT_MS`). |
| **Cancelling** | Anthropic can't stop the session. The row is marked cancelled, a late report is ignored, and the task page says the session may still be running. |
| **Reporting: callback** | With `ROUTINES_CALLBACK_URL` (Hephaestus's public URL): the run posts `{ outcome, summary, artifacts }` (`RoutineReport`) to `POST /v1/routine-runs/{id}/report` with its one-time token as a bearer token (no Pistis token; a wrong token or unknown run is `401`, refused ones limited per address; after the first report, the run's end or its cancellation `ROUTINE_RUN_CLOSED`). Its artifacts go through the execution's `ArtifactSink` (text and JSON, within its limits). The person allows Hephaestus's host in the routine's cloud environment. |
| **Reporting: the branch** | Works on localhost: the run's last commit on the branch adds `.aether/result.json` (the same shape). Every `ROUTINES_BRANCH_POLL_MS` (30 s) Hephaestus reads it through GitHub's API with a write token from Proxenos (`GitHubBranches`; outbound only, no webhooks needed) and removes it with a commit before delivery. A file that isn't a report is a failed report. Always looked for, with or without a callback. |
| **Code** | However it reports, when the branch's head moved during the run, the runtime returns the commits as `pushed` and the runner records them like a sandbox's (`TaskRunner.recordPushed`: the execution's repository, the `pull_request` artifact), then review and delivery open or update the pull request as today. The routine only pushes; it never opens the pull request itself. |
| **Checks and reviews** | As for any task (`docs/tasks.md`, `docs/agent-reviews.md`): `artifact`, deliverable, `judge` and `manual` checks, and a reviewing agent (a Mastra one). What fails goes back as a follow-up run of the routine (a new round, a new session), counted against the same limits as a Mastra run's. **`command` checks** run in a sandbox of Hephaestus's own, made for each round after the routine reports (`ExecutionPreparer.checksSandbox`: purpose `checks`, `<execution>-checks`, on the version's sandbox settings, its repository checked out at the task tree's branch, so on what the routine pushed; released after the round, `releaseChecks`); `SANDBOX_DRIVER=none` fails the execution without retrying. A `pull_request` deliverable passes on what the routine pushed (the runtime's `pushed`, the branch's head having moved), not on commits in the checkout. |
| **Limits** | Hephaestus starts a routine at most `ROUTINES_MAX_STARTS_PER_HOUR` (30) times an hour, counted in `routine_runs`, waiting while it's reached; a `429` waits `Retry-After` and starts it again (nothing was started). Tasks' `concurrencyLimit` caps how many run at once. |
| **Costs** | Nothing goes through Pylon, so no metering and no budgets: the subscription's limits replace them. Iris says so on the agent and the task ("Runs in Claude Code", above the executions, whose cost then shows only the judges' and reviewers' calls). |
| **Policies** | APS (`docs/policies.md`) with the version's pin, `runtime_engine: routine` in the metadata (`PolicyRun.engine`): the text sent is checked at the **input** point as one `user` message before the routine is started (`ApsPolicyProcessor.checkSent`: a `redact` or `transform` of it is what's sent; a denial closes the run and fails the execution `policy_denied`, nothing started), and the report at the **output** point, its summary then each artifact (`checkReceived`; any change denies, as for an output; a denial fails the execution `policy_denied` before its artifacts are kept); OPA not answering is a retryable infrastructure failure. Tool calls inside the session are Claude Code's, under the routine's own permissions, and never seen. Approvals (`review.artifactKinds`, approval policies) apply to its artifacts as to any. |

### What the routine's own prompt says

The person writes it once in claude.ai; Iris shows it on the agent's page:

> You run tasks from my Aether-os. The `routine-fire-payload` is the task: do it in the named repository, commit to the named branch and push. When you're done, report as the payload says (the callback, or `.aether/result.json` as the last commit). Never push to another branch.

## Not yet

- **A live run** against a real routine (it needs a person's routine and token).
- **Workflows' task steps:** Kairos's workflow runs send no `onBehalfOf` yet, so a routine agent's step is refused; a run's starter (`startedBy`) or its automation's creator would be it.
- **The checks' sandbox on Iris's form:** the API takes a routine version's sandbox image, sizes and network for its checks; Iris's version form doesn't offer them yet (the defaults apply).

## What changes where

| Where | Change |
|---|---|
| `contracts/` | Agora and Hephaestus: the engine and routine fields on agent versions (and Agora's event); Hephaestus: the routine credentials, the report endpoint and `RoutineReport`, the error codes `AGENT_ROUTINE_NOT_OWNER`, `AGENT_ROUTINE_UNSUPPORTED` and `ROUTINE_RUN_CLOSED`. |
| **Agora** | The fields and their checks; events carry them to Hephaestus's copy. |
| **Hephaestus** | `RoutineCredentials` (OpenBao), the ownership rule at task creation, `RoutineAgentRuntime` beside Mastra's (`EngineAgentRuntime` chooses by the version's engine), `RoutineApi` (`HttpRoutineApi`, `ROUTINES_API_URL`), `routine_runs` (`RoutineRunsService`), the report endpoint, `GitHubBranches`, the `429` and the hourly limit; APS on the text sent and the report; the checks' sandbox; `onBehalfOf`; the routine runs on the executions list (`routineRuns`: round, status, session). Tests: `routine-agent-runtime.spec.ts` (the runtime against fakes, the payload, its policies, Anthropic's API at a local server), `verifier.spec.ts` (a pushed `pull_request`), `test/routines.e2e-spec.ts` (the ownership rule with commands on someone's behalf, the report endpoint, a run through the runner with its callback, command checks sent back to the routine). |
| **Kairos** | `onBehalfOf: automation.createdBy` on every `task.create` an automation sends. |
| **Iris** | Built: the engine and the routine's ID on the agent version form (`versionFromForm`, the signed-in person as `ownerUserId`; tools, skills, sandbox and network hidden), on the agent's page the owner's token (`RoutineSection`, Hephaestus's routine credentials, write-only) and the routine's prompt, the session linked in the task's activity (`messageParts`, only `claude.ai/code` addresses), the policy pin on a routine version, and "Runs in Claude Code" on the task page (`routineSession`: the latest run's session, with the cost note). |
| **Themis** | Nothing to change: `runtime_engine` is in every decision's metadata (`docs/policies.md`), so an organization's set can deny routine agents. |

## Open questions

- **Anthropic's terms.** The docs describe the API trigger for one's own tools and don't speak of other platforms. Aether-os starting one person's routine for that person's own tasks reads as that; anything wider (an organization's agents on someone's subscription) is out until Anthropic says otherwise.
- **The callback's host.** Only once Aether-os is deployed somewhere reachable (`docs/missing.md`, Deployment); until then the branch path.
- **Non-code tasks without a callback.** The branch path needs a repository; a task without one needs the callback.
- **Results back from Anthropic.** If routines get a status API or a webhook, it replaces the polling and the result file.

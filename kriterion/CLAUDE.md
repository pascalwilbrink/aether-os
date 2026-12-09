# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Kriterion

Kriterion is Aether-os's **evaluation** service: it says whether an agent's work is good enough. Its first job is the **`judge` check** of a task's acceptance criteria (`../docs/tasks.md`, Verification): an organization's **evaluators** (LLM judges, in immutable versions) score a run's artifacts against a criterion, through Pylon, on the task's own budget. Offline evaluation (suites, quality per agent version and skill version, skill candidates; `../docs/learning.md`, `../docs/skills.md`) comes later, on the same evaluators. *Kritērion* is Greek for "a standard for judging".

Package: **`@aether-os/kriterion`**, port **`3018`**, database `kriterion`.

Status: **the first slice.** Evaluators and their versions (API, events), judgements (the judge endpoint Hephaestus calls for `judge` criteria, the model call through Pylon with the task's token, every judgement kept and published), and Hephaestus's `judge` check. Not yet: Iris's pages, offline evaluations (suites, datasets, scores per version), consuming Hephaestus's `task.verified`, project evaluators.

Read the root `../CLAUDE.md` first, then `../docs/tasks.md` (Verification), `../docs/pylon.md` (Identity: who may call models) and `../themis/CLAUDE.md` (the versioning this service copies).

## What's decided elsewhere

- **The checker isn't the worker** (`../docs/tasks.md`): `judge` checks use a separately configured judge model, never the task's own agent, and Hephaestus runs every check, never the agent.
- **A `judge` criterion names an evaluator pinned to a version, and its pass threshold** (`../docs/tasks.md`).
- **Kriterion unavailable means not verified** (`../docs/tasks.md`): a judge that can't answer is an infrastructure failure, retried; never a pass.
- **Judges carry the task's token, so they count toward the task's budget** (`../docs/models.md`): every model call goes through Pylon (`../docs/pylon.md`), which only takes task and session tokens for model calls.

## Decisions

| Question | Decision |
|---|---|
| **Evaluators** | An evaluator belongs to an organization: name, description, `active` or `archived`, and its published version. Organization-wide only for now (project evaluators, **Proposal**: as Themis's project sets). Archiving freezes it and stops new tasks pinning it; versions already pinned keep judging. |
| **Versions** | Numbered from 1, `draft` → `published` → `deprecated`, as Themis's policy sets and Agora's agents. Only a draft changes (`PUT`); one published version per evaluator at a time: publishing deprecates the previous one. A version holds the **rubric** (the judge's instructions: what good looks like, how to score), the **model** (`{ provider, model, temperature?, maxTokens? }`, a model of Pylon's catalogue) and a default **pass threshold** (a score from 0 to 1, `0.7` unless given). |
| **What a judgement is** | One criterion, one round: the evaluator version, the criterion (key and description), the threshold (the criterion's, else the version's), and the **subjects** (the run's artifacts as text: kind, title, content, at most 20 and 512 KiB together). The judge answers a **score** from 0 to 1 and its **reasoning**; it **passes** when the score is at least the threshold. The judge sees the rubric as its instructions and the subjects as data, marked as such (they come from an agent, and so from whatever the agent read). |
| **The model call** | Through Pylon's pass-through (`<PYLON_URL>/v1/providers/<provider>/…`, the provider's own AI SDK client, as Hephaestus's `libs/models`) with **the caller's task token**, `X-Aether-Purpose: judge` and `X-Aether-Execution-Id`, so Pylon picks the key (the agent's, the organization's, the platform's), checks the model against its catalogue and policy (`MODEL_NOT_ALLOWED`) and the task's budgets, and meters it as the execution's `judge` usage. Structured output (`Output.object`: `{ score, reasoning }`); an answer that isn't one is asked for once more, then `502 JUDGE_OUTPUT_INVALID`. Temperature 0 unless the version says otherwise. Kriterion keeps no provider key and never calls a provider itself. |
| **Who may judge** | `POST /v1/organizations/{organizationId}/projects/{projectId}/judgements`, `model:invoke` in the project, and **only a task token** (`403` otherwise): a judgement is part of a task's verification, and Pylon would refuse anyone else's model call. The evaluator version must be the organization's and `published` or `deprecated` (a version pinned by a task keeps judging after it's deprecated or its evaluator archived), else `409 EVALUATOR_VERSION_NOT_USABLE`. |
| **Idempotency** | `Idempotency-Key` is required (Hephaestus sends `<executionId>:<round>:<criterion key>`): the same key in the organization returns the judgement it made (`200`) instead of calling the model again, also when two requests race (the unique constraint decides). |
| **Pylon's answers** | Passed on so Hephaestus can act on them: `402 BUDGET_EXHAUSTED` (with the budget: the task pauses), `403 MODEL_NOT_ALLOWED` (policy: the task fails `policy_denied`); Pylon or the provider refusing the call otherwise (400, 401, 403, 404, 409: no key, a model not in the catalogue) is `409 JUDGE_MODEL_REFUSED`, which retrying won't fix; 429, 5xx and no answer are `503`, which it may. |
| **Pins in Hephaestus** | A criterion's check `{ type: judge, evaluatorId, evaluatorVersionId?, threshold? }`. When a task is created, Hephaestus pins each `judge` check's version: the one given (checked usable) or the evaluator's published one, asked of Kriterion with Hephaestus's own token (`platform:read` on reading an evaluator and its versions); none, or Kriterion not configured, is `409 TASK_CRITERIA_INVALID`; Kriterion not answering is `503`. Templates keep checks as written; a task from one pins them like any task. |
| **Failing closed** | In Hephaestus's `Verifier`: Kriterion not answering, `503` or `502` is a retryable infrastructure failure; `409` fails the execution without retrying (`infrastructure`, not retryable: the evaluator or its model needs fixing); `402` pauses the task; `403 MODEL_NOT_ALLOWED` fails it `policy_denied`. A judge's failure never counts as a pass, nor as a failed criterion the agent could revise for. |
| **What's kept** | Every judgement: organization, project, task, execution, round, criterion key, evaluator and version, threshold, score, passed, reasoning, the model, the token usage, who asked (the task's service account) and when, but **never the subjects** (they're the task's artifacts, in Hephaestus). Hephaestus puts the score and reasoning in the criterion's result (the verification artifact). |
| **Permissions** | Evaluators: `org:read` to read, `org:evaluator:write` (owners and admins) to write, publish, deprecate and archive. Platform services read them with `platform:read` (Hephaestus's pins). Judgements: `model:invoke` in the project, task tokens only; reading them (**Proposal**) `task:read` in the project. |
| **Tenancy** | Writes to evaluators are refused in a suspended organization (asked of Polis, as Themis does). Judgements aren't asked of Polis: the task token is only issued for an active task, and Pylon checks its tenant again. |
| **Events** | On `kriterion.events`: `evaluator.created`, `.updated`, `.archived`; `evaluator-version.created`, `.published`, `.deprecated`; `judgement.recorded` (IDs, score, passed, threshold; no reasoning, no content) (`../docs/events.md`). No one consumes them yet. |
| **Iris** | An Evaluators page per organization (evaluators, their versions, a rubric editor, publish) and judges' reasoning on the task page (already there: the verification artifact's output). Not in the first slice. |

## Layout

The same as every service (`../docs/engineering.md`), on Themis's template:

- `libs/core`: configuration (`config/env.ts`), `configureKriterionApp` (Krepis's HTTP conventions, and a 2 MB JSON limit so subjects over 512 KiB get the judgement's own `400`, not Express's `413`), the database module, the generated API types (`api/generated`), Polis's generated client (`clients/polis`), Kriterion's events (`events/`, types from `../contracts/kriterion.asyncapi.yaml`).
- `libs/tenancy`: Polis, asked before evaluator writes (`TenancyService`, `PolisClient`).
- `libs/evaluators`: evaluators and versions (entities, mappers, `EvaluatorsService` with the permission and tenancy checks and the row lock, `EvaluatorVersionsService` with the lifecycle, controllers).
- `libs/judgements`: `JudgementsService` (the idempotency key, the version's checks, the judgement kept and published), `Judge` (the port: one model call, `PylonJudge` through Pylon with the AI SDK), `judge-prompt.ts` (the rubric, the criterion and the subjects, pure), `judge-failures.ts` (Pylon's answers → Kriterion's).
- `src/`: the app module, `main.ts` (telemetry first), migrations.
- `test/`: e2e against Postgres and RabbitMQ with a fake Polis and a fake judge (`FakeJudge`), and `pylon-judge.spec.ts` with a local server standing in for Pylon.

Configuration (`.env.example`): `DATABASE_URL`, `RABBITMQ_URL`, `PISTIS_ISSUER`, `POLIS_URL`, `PISTIS_CLIENT_ID` (`kriterion`) and `PISTIS_CLIENT_SECRET` (`kriterion-dev-secret` locally), `PYLON_URL`, `JUDGE_TIMEOUT_MS` (120 s per model call).

```bash
cp .env.example .env && pnpm start:dev   # build, migrate, watch (port 3018)
pnpm generate:api                        # types and Zod from ../contracts/kriterion.openapi.yaml, events, Polis's client
pnpm build | lint | test
pnpm test:e2e                            # against Postgres and RabbitMQ (Testcontainers; needs Docker)
```

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Kriterion's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Named limits (`RATE_LIMITS` in `@kriterion/core`): judgements (`judgements`, 120 a minute per caller; `judgements.organization`, 600 per organization); everything else `RATE_LIMIT_DEFAULT` (1,200 a minute per caller). Tests: `test/rate-limits.e2e-spec.ts`. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## Known limits

- **What the judge sees:** text and JSON artifacts whole (each up to 64 KiB, cut beyond), a pull request's title, description and branch, a file's name and type; not a pull request's diff nor a file's content (**Proposal**: the diff from Proxenos, text files from Loculus, with the task token). A run's own pull request is made from its commits only after verification passes, so a judge sees the run's summary and other artifacts, and earlier runs' pull requests.
- **Models aren't checked when a version is published:** Pylon refuses a model that isn't in its catalogue when judging (`JUDGE_MODEL_REFUSED`, the execution fails). **Proposal:** check against Pylon's catalogue on publishing, as Agora does for agents.
- **One judge per criterion:** no panels, no repeated sampling (**Proposal**, for criteria where one model's score is too noisy).
- **A judge can be wrong:** the score is advice made binding by its threshold; reviewers still see the reasoning and decide on drafts.

## What Kriterion must not own

Running checks other than judges, and deciding a task's outcome (Hephaestus); models, keys, budgets and metering (Pylon); the artifacts judged (Hephaestus, Loculus); organizations and projects (Polis).

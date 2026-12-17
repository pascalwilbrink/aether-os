<p align="center">
  <img src="assets/logo.webp" width="240" alt="Kriterion: a hand holding a measuring rod beside a compass and a glowing checkmark" />
</p>

<h1 align="center">Kriterion</h1>

<p align="center"><em>A standard for judging: evaluation in Aether-os.</em></p>

Kriterion says whether an agent's work in [Aether-os](../CLAUDE.md) is good enough. An organization's evaluators, LLM judges kept in versions, score a task's work against its `judge` acceptance criteria while Hephaestus verifies it. Suites of cases test an agent version offline, before people rely on it.

## What it does

- **Evaluators** in versions (draft, published, deprecated). Each version has a rubric, a model and a pass threshold.
- **Judgements:** Hephaestus asks for one for each `judge` criterion, with the task's token. The model call goes through Pylon on the task's budget, and the judge's score and reasoning become the criterion's result. A judge that can't answer is never a pass.
- **Suites** in immutable versions: cases, each a task's brief with its acceptance criteria.
- **Evaluations** of an exact agent version. Each case and repetition runs as a Hephaestus task, sent as a `task.create` command. Kriterion follows the tasks through Hephaestus's events and summarizes them: pass rate, first-round pass rate, mean rounds, mean judge score.
- **Cost and cancelling:** an evaluation's cost comes from Pylon and can be capped (`maxCostUsd`). Cancelling an evaluation cancels its tasks.
- **Events** for every change (`kriterion.events`).

Judgements keep the score and reasoning, never the artifacts judged. Iris's pages, and evaluating skill versions, come next. The design and its known limits are in [`CLAUDE.md`](CLAUDE.md); verification is in [`docs/tasks.md`](../docs/tasks.md), and where evaluation fits in how agents improve is in [`docs/learning.md`](../docs/learning.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3018
```

Judging needs Pylon running (`PYLON_URL`) and a provider key for the evaluator's model.

```bash
pnpm test             # unit tests: lifecycles, the judge's prompt, suites, summaries, costs
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/kriterion.*.yaml and the clients it uses
```

The HTTP API is [`contracts/kriterion.openapi.yaml`](../contracts/kriterion.openapi.yaml), its events [`contracts/kriterion.asyncapi.yaml`](../contracts/kriterion.asyncapi.yaml).

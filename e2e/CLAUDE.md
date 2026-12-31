# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## E2E

`@aether-os/e2e` runs **the whole flow against a running Aether-os** (`../CLAUDE.md`), through the services' public APIs and the tokens a person or client would have, so what fails here fails for people too:

1. a user with a password (Pistis's operator API, the `operator` development client);
2. signing in as Iris does (authorization code with PKCE, Pistis's password form), first without an organization;
3. an organization (Polis; the user becomes its owner), then a token for it (`urn:aether-os:org:<id>`, roles from Polis);
4. a department, the user as a person in it, a team in it with the person, and a project in it (Polis);
5. the agent's model: the first active chat model of Pylon's catalogue, or `E2E_MODEL_PROVIDER` / `E2E_MODEL`; with `E2E_PROVIDER_KEY`, the organization's key for that provider (Pylon);
6. an agent and its first version, published (Agora, which checks the model with Pylon and its policy with OPA);
7. a service account, an organization `member` and a project `editor` (Pistis, Polis);
8. a task for the agent (Hephaestus, tried again until its copy of the agent is in), followed until it succeeds, fails, waits for a review or pauses; then its executions and artifacts are printed; then the agent called from outside (`../docs/agent-calls.md`): an API key of the service account limited to the project and the agent, exchanged at Pistis, one AG-UI run on the per-agent endpoint (it must finish with `E2E_PROVIDER_KEY`; without one the model call is refused and `RUN_ERROR` is accepted);
9. an automation starting the agent on work it's made responsible for (Kairos, `ergon.work-assigned`, its tasks running as the service account);
10. a work item in the project (Ergon, `todo`, no review of its own);
11. the agent made responsible for it (Ergon, tried again until its copy of the agent is in);
12. the task Kairos starts for it (the automation's run; one `rejected` or `skipped` fails the step with its reason), followed like the first;
13. Ergon following the task (its execution) and moving the work to `in_review`;
14. the person approving it (`approve`, with `If-Match`): the work is `done`;
15. a task whose results need approval (`review.artifactKinds: ['*']`), followed until it's `awaiting_review` with a `draft`;
16. the person approving the draft (`…/artifacts/{id}/approve`, with `If-Match`): the task succeeds;
17. a workflow (Kairos) whose first version, published, is a task step for the agent (its title and instructions from `{{trigger.input.topic}}`), then an approval (`{{steps.write.taskId}}` in its instructions), then an end either way;
18. a run started by hand (`inputs.topic`, its tasks as the service account), its task step's task followed until it succeeds;
19. the run waiting at its approval, approved by the person (`…/steps/{id}/approve`): the run `succeeded`;
20. a builder agent's template (an Agora agent with its first version on the flow's model, with a sandbox) and a starter kit with two files of its own that depends on it and names it as its setup task's agent, both published (Archeion; `src/kit.ts`);
21. a provisioning plan for a new project from the kit (Archeion: its steps `project`, `builder`, `setup`, and the files it writes);
22. the plan applied with the person's token (Initium: the project in Polis, the service account made its `editor`, the agent created and published in Agora, the setup task in Hephaestus), `completed`;
23. the setup task followed until it succeeds, its execution having written the kit's files in its sandbox before the agent ran (`scaffold.written`).

It passes when every task succeeds with a primary artifact, the work is done, the workflow run succeeded and the kit's files were written. Every run makes its own user and organization (`e2e-<run>`); nothing is cleaned up.

Not covered yet: repositories (the setup task runs without one, its files in `/workspace/app`), automations starting workflows, workflows' wait, event, branch and work steps. Atlas's and Iris's pages are the browser suite's (below).

## Running it

```bash
pnpm start:dev                     # from ../: infrastructure and every service
pnpm --filter @aether-os/e2e flow  # or `pnpm flow` here
```

It needs Pistis, Polis, Agora, Pylon, Hephaestus, Themis, Kairos, Ergon, Initium, Loculus (with RustFS) and Archeion running, Hephaestus with a Docker engine for the setup task's sandbox (`SANDBOX_DRIVER=docker`, as `.env.example` has it), and OPA with Themis's bundle (Agora's check of the model's policy fails closed without it; Themis needs the `opa` binary, `OPA_PATH`, `../themis/CLAUDE.md`). Hephaestus's `.env.example` has `AGENT_RUNTIME=echo`: the agent answers without a model, so the flow passes without a provider key. With `AGENT_RUNTIME=mastra` the agent calls its model through Pylon; give it a key:

```bash
E2E_MODEL_PROVIDER=anthropic E2E_PROVIDER_KEY=sk-ant-… pnpm flow
```

Without one the run fails at the model call, with Pylon's reason in the execution's error (`MODEL_KEY_MISSING`).

Configuration (`src/config.ts`): `PISTIS_URL`, `POLIS_URL`, `AGORA_URL`, `PYLON_URL`, `HEPHAESTUS_URL`, `KAIROS_URL`, `ERGON_URL`, `ARCHEION_URL`, `INITIUM_URL` (the local ports by default), `E2E_OPERATOR_CLIENT_ID` / `E2E_OPERATOR_CLIENT_SECRET` (`operator` / `operator-dev-secret`), `E2E_CLIENT_ID` and `E2E_REDIRECT_URI` (Iris's public client), `E2E_MODEL_PROVIDER`, `E2E_MODEL`, `E2E_PROVIDER_KEY`, `E2E_TASK_TIMEOUT_MS` (5 minutes, for each task).

## The vocabulary experiment

`pnpm vocabulary-experiment` (`src/vocabulary-experiment.ts`) runs Episteme's experiment (`../episteme/CLAUDE.md`, Concepts, Does it help agents) against a running Aether-os, as a person of an existing organization (`E2E_LOGIN`, `E2E_PASSWORD`, `E2E_ORGANIZATION_ID`): it copies an agent's published version (`E2E_AGENT_ID`, or `E2E_AGENT_VERSION_ID`) into four versions of a new agent, one per `runtime.vocabulary` (`none`, `tools`, `brief`, `glossary`; published in turn, so three end deprecated, which Kriterion still evaluates), starts a Kriterion evaluation of each on the same suite version (`E2E_SUITE_ID`, `E2E_SUITE_VERSION`) in a project (`E2E_PROJECT_ID`) as a service account (`E2E_SERVICE_ACCOUNT_ID`), with `E2E_REPETITIONS` (3; at least 2, for the spread) and `E2E_MAX_COST_USD` each (5), waits (`E2E_EXPERIMENT_TIMEOUT_MS`, an hour), and applies the decision rule agreed beforehand (`src/vocabulary/decide.ts`, tested): vocabulary cases are those whose key starts with `E2E_VOCABULARY_CASE_PREFIX` (`vocabulary.`), the rest are the control; an arm is kept when its vocabulary pass rate beats `none`'s by more than the larger run-to-run spread (at least 5 points) without the control cases getting worse by as much, `glossary` only when it also beats `tools` that way, and the cheapest kept arm per result is recommended. It prints a table and writes `vocabulary-experiment.json` (`E2E_REPORT`, ignored by git); `E2E_ARMS` (the report's `arms`) evaluates the same versions again. The suite is the organization's to write (Iris's Suites): tasks phrased in its own terms, with `judge` criteria checking they were understood. `KRITERION_URL` defaults to `localhost:3018`. Results that failed for the platform's reasons (`failureReason` `infrastructure`: a model key missing, the judge refused) are counted and warned about: such a run measures nothing.

**A demo organization to run it on:** `pnpm vocabulary-seed` (`src/vocabulary-seed.ts`) makes a user, an organization, a project, the user as a person, a service account (organization `member`, project `editor`), the model (as the flow chooses it) and with `E2E_PROVIDER_KEY` its key, an agent with a published version, a fictional freight company's 20 concepts imported as CSV, then submitted, approved and published by the user (Episteme, `EPISTEME_URL`, `localhost:3014`), a judge (Kriterion's evaluator on the same model, published) and a suite of 12 `vocabulary.*` and 4 `control.*` cases judged by it (`src/vocabulary/demo.ts`, tested: the terms are ones a model can't guess, each criterion states the right answer and the rule, since the judge doesn't see the vocabulary). It writes the experiment's configuration to `vocabulary-seed.env` (with the user's password, mode 600) and the IDs to `vocabulary-seed.json`, both ignored by git; `--run` runs the experiment at once. It needs Pistis, Polis, Pylon, Agora, Themis with OPA, Episteme, Kriterion and Hephaestus, and real numbers need Hephaestus's `AGENT_RUNTIME=mastra` (its `.env.example` has `echo`, whose answers the judge fails):

```bash
E2E_MODEL_PROVIDER=anthropic E2E_PROVIDER_KEY=sk-ant-… pnpm vocabulary-seed --run
# or later: set -a; . ./vocabulary-seed.env; set +a; pnpm vocabulary-experiment
```

At the default 3 repetitions that's 4 × 48 tasks, each with a judge's call, capped at `E2E_MAX_COST_USD` per arm.

## Browser

`pnpm browser` (`playwright test`, `playwright.config.ts`, `browser/*.pw.ts`) runs **Atlas and Iris in Chromium** against the same running Aether-os, one person in one browser, the tests in order (each goes on from the one before; `test.describe.configure({ mode: 'serial' })`):

1. a user with a password (Pistis's operator API, as the flow makes one);
2. signing in to Atlas on Pistis's own form;
3. Atlas's onboarding: the organization, structure, the model key and GitHub skipped, a project (every kit offered; one that writes files asks for its setup agent's model; this one starts empty), colleagues skipped, finished (Initium), ending on the catalog with its welcome and the shared starter kits;
4. a department (its dialog), a project created in it (its dialog, the slug following the name, the department chosen, with its automation for assigned work), moved out of it and archived (its page), the person on Members as the owner, the monthly budget on Models & providers, a tool server added (its page says nothing answers at its URL) and removed (Capabilities), a council (two agents made and published through Agora's API, the council created in its dialog, version 1 written with a facilitator and a member and published, its members, then archived), Agent quality listing the council's chair without finished tasks and linking to its Outcomes page in Iris, the verified email requirement turned off and on (Settings) and the Invitations page's link to it, the organization's deletion asked (after confirming it's them on Pistis's form, `/auth/reauthenticate`, since deleting needs a sign-in under 5 minutes old; its slug typed) and the organization kept (Settings, the sidebar's *Being deleted*), then an export of its data asked for (confirming it's them when Polis wants a fresh sign-in), followed until it's ready and downloaded: the manifest names the organization and Polis's part matches the manifest's SHA-256 (`../docs/export.md`; the Flow workflow has Polis wait only for the services it runs, `EXPORTING_SERVICES`);
5. signing in to Iris (Pistis remembers the person, or its form again), `/orgs` linking to Atlas's onboarding, the organization, its first-visit tour skipped;
6. the onboarding's project in Iris, its Settings tab linking to Atlas for its roles and the organization's budget;
7. the project's Workflows tab: a new workflow, its editor step by step on the example (an approval, then the end), a wait added after the approval and made 2 hours, saved and published (version 1's steps read "Waits 2 hours."), then the JSON tab with the wait;
8. the chair's Outcomes page, opened from its agent page: nothing finished across the organization, then none in the onboarding's project;
9. Iris's old addresses of what Atlas owns (`/members`, `/budget`, `/model-keys`, `/tool-servers`) arriving in Atlas.

`browser/second-factors.pw.ts` (its own person and page, in order): an authenticator app and a passkey added on Pistis's Security page (`/account/security`), the passkey in Chromium's virtual authenticator (WebAuthn over the DevTools protocol: discoverable credentials, the person verified); signing in to Atlas with the password and the app's code (a TOTP computed in the test, a step after the one confirmed, since Pistis never takes a step twice); then with the passkey alone (`../docs/mfa.md`, step 6).

It needs Pistis, Polis, Initium, Pylon, Hephaestus, Agora, Kairos (a new project's automation), Archeion (the catalog the onboarding ends on), Kriterion (Agent quality and the Outcomes page) and Themis with OPA (Agora checks the agents' versions), Atlas (`ATLAS_URL`, `localhost:3012`) and Iris (`IRIS_URL`, `localhost:3010`, as `pnpm start:dev` runs it), and Chromium for Playwright (`pnpm exec playwright install chromium` once). Failures keep a screenshot and Playwright's page snapshot in `test-results/` (ignored by git); traces are off (`--trace on` to debug one). Selectors are what a person sees (roles, labels, headings), never classes; a page's text changing breaks them on purpose.

```bash
pnpm browser                       # against pnpm start:dev
```

## Code

Plain TypeScript run by Node's type stripping (`node src/flow.ts`; Node 22.18 or later): no build step, no dependencies at runtime (the browser suite has one, `@playwright/test`, installed only where it runs), imports with `.ts` extensions and only erasable syntax (`erasableSyntaxOnly`). `pnpm build` only type-checks.

- `src/flow.ts`: the steps (`step` prints each with its time, or which one failed); `finishedTask` follows a task and prints it.
- `src/kit.ts`: the flow's starter kit and its builder agent's template, as package files (tested in `kit.spec.ts`).
- `src/sign-in.ts`: `signIn` (the browser's side of Pistis's sign-in, with a `CookieJar`), `clientToken` (client credentials).
- `src/http.ts`: `call` (JSON, `ApiError` with the problem's status, code, detail and errors; no answer names the URL), `eventually` (tries until there's an answer).
- `src/config.ts`: the configuration from the environment.
- `src/vocabulary-experiment.ts` and `src/vocabulary/decide.ts`: the vocabulary experiment and its decision rule; `src/vocabulary-seed.ts` and `src/vocabulary/demo.ts`: its demo organization.
- `browser/management.pw.ts`: the browser suite; `browser/second-factors.pw.ts`: second factors; `browser/config.ts` where Atlas, Iris and Pistis are.

```bash
pnpm build | lint | test | format    # unit tests: configuration, the cookie jar, errors and waiting
```

`pnpm flow` isn't `test:e2e`, so `ci.yml` doesn't run it. **The Flow workflow** (`../.github/workflows/flow.yml`) does, on every push to `main`, nightly, by hand (`workflow_dispatch`) and on pull requests that change the flow (`e2e/`, the all-in-one image, the workflow): it builds the all-in-one image (the root `Dockerfile`, with the build cache `ci.yml`'s image job fills), starts Postgres, RabbitMQ, OpenBao and RustFS from `docker-compose.yml`, pulls the sandbox image, runs the image on the host's network with the host's Docker socket (Hephaestus's sandboxes) with `.env.example` as its environment and only the services the flow needs (`AETHER_SERVICES`), waits for each one's `/health/live`, starts OPA once Pistis and Themis are up and waits for its bundle, then runs `node src/flow.ts` with Hephaestus's echo runtime (no model key), then installs e2e's packages and Chromium and runs `pnpm browser`. On a failure it prints the services' and OPA's logs and keeps the browser suite's `test-results/` as an artifact. Pull requests changing Atlas, Iris or `@aether-os/sign-in` run it too.

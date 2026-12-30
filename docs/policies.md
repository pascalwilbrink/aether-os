# Policies

How agent runs are checked against policy: the [Agent Policy Specification](https://agentpolicyspecification.github.io) (APS) in Hephaestus, decisions from OPA, and policies that Themis will own.

Status: **steps 1 and 2 built**: Hephaestus enforces APS on every task execution and session turn with decisions from OPA; OPA decides with Themis's bundle (the platform's base policies and every organization's policy sets, `../themis/CLAUDE.md`). Agent versions pin an agent set's version (Agora, checked by Themis; Hephaestus passes it). `redact` and `transform` are applied, decisions are on the runs' traces, and Pylon checks every model call's model against policy (Models, below), and policy can require approval of a task's artifacts (Approvals, below). Iris's Policies pages are next.

## Decisions

| Question | Decision |
|---|---|
| Specification | **APS** 0.1, our own draft. Its core (contexts, decisions, `ApsEngine`) lives in Hephaestus (`libs/policies/src/aps`), brought in from the reference SDK (`@agentpolicyspecification/core` 0.1.0) so it can change with Aether-os; nothing depends on the SDK. |
| Where decisions come from | **OPA** (`POLICY_DRIVER=opa`, `OPA_URL`): one decision per interception point, `data.aether.aps.<point>.decision`. Hephaestus calls OPA's data API itself (`OpaDecisions`). |
| What is checked | Every model call's **input** (the whole prompt), every **tool call** (before it runs) and every **output** (the text of every model call), in tasks and in sessions (agents, facilitators and members). |
| How | A Mastra processor (`ApsPolicyProcessor`): `processLLMRequest` (input, the prompt as it goes to the model), `processOutputStep` (output, before the step's tools run) and `processInputStep`, which wraps every tool of the step (Mastra's workspace (shell) and skill tools too) so each call is checked as it runs, with the arguments the policies leave. A tool without `execute` (a session's frontend tools) is checked in `processOutputStep`. Not the reference SDK's Mastra integration: its `withAps` checks only the first input and the final text, and `withApsTools` only the tools passed in, missing Mastra's own workspace and skill tools. |
| Failing | **Closed.** `on_error: deny`: OPA unreachable, slower than `OPA_TIMEOUT_MS`, without the policy, or answering anything but an APS decision denies. |
| A denial | Of the **input** or the **output**: ends the run, nothing the model asked for runs and nothing it wrote is kept. A task's execution fails `policy_denied` (not retried; the error says where and why); a session's run ends with `RUN_ERROR` `POLICY_DENIED`. |
| A denied **tool call** | **Back to the agent** ("not this"): the call doesn't run, and the model reads `Denied by policy: <reason>` as the tool's error and can do the work another way. The denial is in the activity log like any other. It ends the run instead ("never") when the denial says `halt: true` **(Proposal: Aether's extension of APS's `deny`)**, or when the run already had `POLICY_MAX_DENIED_TOOL_CALLS` (5) denied, so an agent can't probe the policies call after call **(Proposal)**. A tool can't throw past Mastra, so the processor keeps the denial and throws it at the next hook: before the next model call, or when the run would finish (`processOutputResult`); the runtime and the session also check the processor afterwards. Further calls of that step aren't run. |
| An evaluation that failed | Denied too, but an infrastructure failure: a task's execution is retried like any other (`docs/tasks.md`, Retries), a session's run ends with `POLICY_UNAVAILABLE`. |
| `audit` | Allowed and recorded. |
| `redact`, `transform` | **Applied** (`aps/apply.ts`) to a copy of the context, which the next policy sees; then carried over. **Input**: the prompt the model gets (`changedPrompt`): a message's text (a user or assistant message keeps its files and tool calls; a tool's result becomes that text) and an assistant message's tool calls' `arguments`; and messages **added** before or after the others (`prepend` or `append` on `messages`: a guardrail), each only a `system` or `user` role and text `content`, an added `system` message (and a `user` one added before) going after the prompt's own leading system messages, since providers take system messages only at the start, a `user` one added after at the end **(Proposal)**; removing messages, adding an `assistant` one, changing a role, a tool's name or the metadata can't be carried over and denies. **Tool call**: the call runs with the arguments the policies left, if the tool accepts them (its own check; otherwise the run ends); changing anything else denies. **Output**: in a **task**, nothing has left yet, so a change of `response.content` is kept (`ApsPolicyProcessor.keptText`): the step's text in the activity log, the execution's summary (and so its `Answer` artifact), the tool calls' `calling_message`, and the model's own earlier answer in the prompt from the next call on **(Proposal)**; changing anything else of the output denies. In a **session** it has streamed already, so a change **denies**; a routine's report came back already, so it denies too. A decision that can't be applied (a bad path or pattern) denies and ends the run. |
| Paths and strategies | APS's dot paths from the context's root (`messages.0.content`, `arguments.query`), a number indexing a list, and `*` for every element or key **(Proposal: Aether's extension)**. `mask`: the value becomes `replacement` (`[REDACTED]` without one), or with a `pattern`, each match in every text within it. `replace`: each match of `pattern` (required) in every text within the value. `remove`: the key or list element goes. A redaction whose path finds nothing does nothing. `set`, `prepend`, `append` (text, or a list) create missing keys. Patterns are JavaScript regular expressions of at most 1,000 characters. |
| Records | Every decision other than `allow` (denials, audits, redactions and transformations, failed evaluations) is in the execution's activity log (Iris's task page) as a warning; in sessions, Hephaestus's log. It's also on the run's trace: a span `aps.decision` (`policy-tracing.ts`) under the execution's span, or the session's request, with the point, decision, policy, reason and the run's IDs (`aether.*`), which the Collector sends to Langfuse as well as Jaeger; there it's an event beside the model and tool calls, a denial or failed evaluation at level `WARNING`, a failed evaluation also an error span. Never the context (it holds prompts). |
| Off | `POLICY_DRIVER=none` (the default) checks nothing, and Hephaestus says so when it starts. Production runs with `opa`. |

## The contract with OPA

Hephaestus asks `POST <OPA_URL>/v1/data/aether/aps/<point>/decision` with `{ "input": <context> }`, for `<point>` `input`, `tool_call` and `output`, and expects `{ "result": <decision> }`, an APS decision: `{ "decision": "allow" }`, `{ "decision": "deny", "reason"?: "…", "policy_id"?: "…" }` (`"halt"?: true` too, Aether's extension), `{ "decision": "audit", "reason"?: "…" }`, `{ "decision": "redact", "redactions": [{ "field", "strategy", "replacement"?, "pattern"? }, …] }` or `{ "decision": "transform", "transformation": { "operations": [{ "op", "field", "value" }, …] }, "redactions"?: […] }` (`redactions` on a transform is Aether's extension, applied after the operations, which the dispatcher uses to merge several sets' changes). No `result`, or anything else, is a failed evaluation.

The `input` documents are APS's contexts:

- **input:** `messages` (`role`, `content`) and `metadata`. The prompt as the model gets it: the agent's instructions and the brief as `system` and `user` messages, the model's earlier answers as `assistant` messages, with their tool calls in `tool_calls` (`tool_name`, `arguments`), and each tool's result as a `user` message (input the model reads, from outside) with `source: "tool"`, `tool_name` and `tool_call_id`. Files are named (`[file name type]`), never inlined.
- **tool_call:** `tool_name` (as the agent sees it: `<server>_<tool>` for a tool server's, `submit_artifact`, the knowledge tools, Mastra's workspace and skill tools), `arguments`, `calling_message` (the text the model wrote with the call) and `metadata` (with `tool_call_id`).
- **output:** `response` (`role: assistant`, `content`) and `metadata`.

### Metadata

APS's `agent_id`, `session_id` (a task's execution, or the session) and `timestamp`, plus the run's IDs, so one set of policies can tell tenants and agents apart:

| Field | |
|---|---|
| `run_kind` | `task` or `session` |
| `organization_id`, `project_id` | The tenant |
| `agent_version_id` | The pinned version |
| `policy_set_version_id` | The policy set version the agent version pins (an agent-scoped set's, Agora's `policySetVersionId`); null for none |
| `task_id`, `top_level_task_id`, `execution_id` | Tasks only |
| `speaker` | Sessions only: `agent`, `facilitator` or `member` |
| `runtime_engine` | `mastra`, or `routine` for a person's Claude Code routine (`docs/routines.md`): its **input** is the text Hephaestus sends the routine (one `user` message; a `redact` or `transform` of it is sent instead), its **output** the routine's report (its summary, then each artifact; any change denies). Tool calls inside the routine's session are Claude Code's and never seen. A policy can deny routine agents outright on `runtime_engine == "routine"`. |
| `step` | The model call within the run (0-based) |

## Where the policies come from

**Themis** (`../themis/CLAUDE.md`, Decisions) serves one bundle, `GET /v1/bundles/aether`, which the platform's OPA polls (locally docker compose's, `../infra/opa/config.yaml`). In it:

- **The base policies** (`../themis/policies/base`, `aether.base.<point>`), for every run: **input** denies a prompt with a private key (a PEM `PRIVATE KEY` block) in it; **tool_call** denies a tool named in `data.aether.policy.denied_tools` (empty) and arguments with a private key; **output** denies an answer with a private key; **model** (Pylon's, Models above) denies a model in `data.aether.policy.denied_models` (empty); **approval** (Hephaestus's, Approvals below) requires nothing.
- **Every published and deprecated policy set version**, each in its own namespace (`data.aether.sets.v_<version ID without dashes>`, moved there from the `policy` package its author wrote).
- **Which apply to whom**: an organization's and each project's published versions (`data.aether.scopes`), and each version's organization (`data.aether.index`).

`data.aether.aps.<point>.decision`, the decision Hephaestus asks for, is the dispatcher's (`aether/aps/decide.rego`): the strictest of the base policy's decision and those of the versions that apply to the run, from its metadata: the organization's sets, its project's, and the version its agent version pins (`policy_set_version_id`; denied when OPA doesn't know it or it's another organization's). `deny` over `redact` and `transform` over `audit` over `allow`; among denials one with `halt` wins, and the sets' redactions and transformations are merged into one decision (every operation, then every redaction, named by every set that asked); a set answering anything but an APS decision denies and halts, as does a pin OPA doesn't know or another organization's; a point a set doesn't define has no say. A set can only tighten what the base allows. Denials and audits from a set name it as `policy_id` (`themis:<policy set ID>/v<version>`), the base's `aether:base`.

A set's version is checked when it's published (Themis's own rules, `opa check --strict` without network builtins, its tests, each point evaluated once), so a broken set can't fail every run closed. `opa test themis/policies/base` runs the base policies' tests.

## Models

Which models an organization, a project or an agent may use (`models.md`, Model choice): **Pylon** asks OPA before every model call and embedding, after its catalogue check and before the budgets (`ModelGateway`, `POLICY_DRIVER=opa`, `OPA_URL`, `OPA_TIMEOUT_MS`).

| Question | Decision |
|---|---|
| The decision | `POST <OPA_URL>/v1/data/aether/model/decision`, the same dispatcher as APS's points (`aether/model.rego`): the base policy (`aether.base.model`: denies `data.aether.policy.denied_models`, `provider/model` or `provider/*`, empty), and every set that applies, which answers `data.policy.model.decision`. Only `allow`, `audit` and `deny` mean anything there: Themis refuses a set answering `redact` or `transform` at `model` when it's published, and the dispatcher denies it. |
| The context | `model`: `provider`, `model`, `kind` (`chat`, `embedding`), `self_hosted` (an organization's own server, Ollama). `metadata`: `organization_id`, `project_id`, `agent_id`, `agent_version_id`, `policy_set_version_id`, `task_id`, `top_level_task_id`, `execution_id`, `session_id`, `purpose` (`X-Aether-Purpose`: `agent`, `knowledge`, …), `timestamp`. Never the request: prompts are APS's, in Hephaestus. |
| Which sets | The organization's and the project's, and the agent version's pin. Pylon keeps each version's pin from Agora's `agent-version.published` (`agent_versions`); a version Pylon hasn't seen is checked without its pin, with a warning in Pylon's log. Agora's backfill (`POST /v1/agents/announce`) sends every published and deprecated version again with its pin, so one run per environment closes that gap for versions published before Pylon kept them. |
| A denial | `403 MODEL_NOT_ALLOWED` with the reason and `policyId`; the call is never made, nor replaced by another model. A task fails `policy_denied` (not retried); a session's run ends with `RUN_ERROR` `POLICY_DENIED`; Seshat's embedding fails like any refused call. |
| Failing | **Closed**: OPA not answering, slower than `OPA_TIMEOUT_MS`, without the policy or answering anything else is `503 POLICY_UNAVAILABLE` (a task retries it as an infrastructure failure). |
| `audit` | Allowed, and logged by Pylon. |
| Off | `POLICY_DRIVER=none` (Pylon's default) allows every model, with a warning at startup. |

**When a version is created**, Agora asks Pylon too (`POST /v1/organizations/{organizationId}/model-policy-checks`, `platform:read`: the model, the agent and the version's pin; Pylon asks OPA with `purpose: check` and `project_id: null`, changing nothing), and refuses a denied model with `409 MODEL_NOT_ALLOWED` (the reason and policy in the message); OPA not deciding is a `503`, and no version is created. A version isn't tied to a project, so only the organization's sets and the pin decide then: a project's set can still deny the model when the agent calls it.

## Approvals

Which artifacts need a person's approval (`tasks.md`, What needs approval): the task's own `review.artifactKinds`, **or** policy; policy only adds. **Hephaestus** asks OPA once for each of an execution's artifacts when the execution completes, before they become `final` or `draft` (`ArtifactsService.complete`, `ApprovalPolicies` in `libs/policies`, `POLICY_DRIVER=opa`): `POST /v1/data/aether/approval/decision`, with the same dispatcher as the other points (`../themis/policies/base/aether/approval.rego`). Verification artifacts are never asked about.

- **The input:** `artifact` (`id`, `kind`, `title`, `primary`, `deliverable_key`, and for a `pull_request` its `repository`, `branch` and `base_branch`; never its content), `task` (`id`, `top_level_task_id`, `parent_task_id`, `review_kinds`: what the task already requires) and `metadata` (organization, project, agent, agent version and its pin, task, top-level task, execution, timestamp).
- **The decisions:** `allow`, `audit`, or `require_approval` (Aether's own decision, with a `reason`), which a set gives as `data.policy.approval.decision`; the strictest wins. A set answering anything else there requires approval (`valid_at`, and Themis's checks refuse it when it's published, `apsDecisionProblem`). A pin the dispatcher refuses still denies, which Hephaestus takes as requiring approval.
- **Failing closed without losing the work:** OPA not answering, no decision or a broken one requires approval (`evaluation_error`, policy `opa:aether.approval`), rather than failing the task after its run: a person decides instead.
- **Recorded:** each artifact keeps why it needed approval (`approvalRequiredBy`: `{ source: task | policy, policyId, reason }`, in the artifacts API), and every decision but `allow` goes on the execution's trace (`aps.decision`, point `approval`).

For example, a project set requiring approval of pull requests against `main`:

```rego
package policy.approval

default decision := {"decision": "allow"}

decision := {"decision": "require_approval", "reason": "Pull requests against main need approval."} if {
	input.artifact.kind == "pull_request"
	input.artifact.base_branch == "main"
}
```

Not yet: the automation's own setting (Kairos; `review.artifactKinds` on the `task.create` command does it today), and the artifact's content in the input (a policy on what a text says would need it, and its size).

## Next steps

1. ~~**Pins**~~: built. An agent version pins an agent-scoped set's version (`policySetVersionId`, checked with Themis when it's created, on `agent-version.published`), and Hephaestus passes it as `policy_set_version_id`. Iris's Policies pages and choosing a pin on an agent version built (2026-12-23).
2. ~~**`redact` and `transform`**~~: applied to the input and to tool calls' arguments (Decisions, above); since 2026-12-29 also to a task's output before it's kept, and messages a policy adds to the input (a guardrail). A session's output stays denied. Open: what an agent's artifacts say (`submit_artifact`'s content is a tool call's arguments, so a `tool_call` policy can change it, but no point sees a file's bytes).
3. ~~**A denied tool call back to the agent**~~: built, with `halt` for "never" and a limit per run (both **Proposal**). Open: whether the base policies' denials (`denied_tools`, a private key in the arguments) should halt.
4. **Policy beyond runs:** ~~the models an organization or project may use, in Pylon~~ (built: Models, above; open: Agora checking a version's model against policy, and versions Pylon hasn't seen); ~~approvals that policy requires~~ (built: Approvals, above; open: the artifact's content in the input).
5. ~~**Langfuse:**~~ built: decisions on the run's trace (Records, above). Open: Langfuse scores or dashboards per policy, once there's a need.
6. **Large prompts:** every model call sends the whole prompt to OPA; if that's slow, send only what changed since the last call.

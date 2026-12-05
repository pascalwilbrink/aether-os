# Policies

How agent runs are checked against policy: the [Agent Policy Specification](https://agentpolicyspecification.github.io) (APS) in Hephaestus, decisions from OPA, and policies that Themis will own.

Status: **steps 1 and 2 built**: Hephaestus enforces APS on every task execution and session turn with decisions from OPA; OPA decides with Themis's bundle (the platform's base policies and every organization's policy sets, `../themis/CLAUDE.md`). Agent versions pin an agent set's version (Agora, checked by Themis; Hephaestus passes it). Iris's Policies pages, `redact` and `transform`, and policy elsewhere are next.

## Decisions

| Question | Decision |
|---|---|
| Specification | **APS** 0.1, our own draft. Its core (contexts, decisions, `ApsEngine`) lives in Hephaestus (`libs/policies/src/aps`), brought in from the reference SDK (`@agentpolicyspecification/core` 0.1.0) so it can change with Aether-os; nothing depends on the SDK. |
| Where decisions come from | **OPA** (`POLICY_DRIVER=opa`, `OPA_URL`): one decision per interception point, `data.aether.aps.<point>.decision`. Hephaestus calls OPA's data API itself (`OpaDecisions`). |
| What is checked | Every model call's **input** (the whole prompt), every **tool call** (before it runs) and every **output** (the text of every model call), in tasks and in sessions (agents, facilitators and members). |
| How | A Mastra processor (`ApsPolicyProcessor`): `processLLMRequest` (input, the prompt as it goes to the model) and `processOutputStep` (output and tool calls, before the tools run). Not the reference SDK's Mastra integration: its `withAps` checks only the first input and the final text, and `withApsTools` only the tools passed in, missing Mastra's own workspace (shell) and skill tools. |
| Failing | **Closed.** `on_error: deny`: OPA unreachable, slower than `OPA_TIMEOUT_MS`, without the policy, or answering anything but an APS decision denies. |
| A denial | Ends the run: nothing the model asked for runs and nothing it wrote is kept. A task's execution fails `policy_denied` (not retried; the error says where and why); a session's run ends with `RUN_ERROR` `POLICY_DENIED`. |
| An evaluation that failed | Denied too, but an infrastructure failure: a task's execution is retried like any other (`docs/tasks.md`, Retries), a session's run ends with `POLICY_UNAVAILABLE`. |
| `audit` | Allowed and recorded. |
| `redact`, `transform` | **Denied** for now ("Hephaestus doesn't apply it yet"): rather than let content through that a policy wanted changed. |
| Records | Every decision other than `allow` (denials, audits, failed evaluations) is in the execution's activity log (Iris's task page) as a warning; in sessions, Hephaestus's log. Never the context (it holds prompts). |
| Off | `POLICY_DRIVER=none` (the default) checks nothing, and Hephaestus says so when it starts. Production runs with `opa`. |

## The contract with OPA

Hephaestus asks `POST <OPA_URL>/v1/data/aether/aps/<point>/decision` with `{ "input": <context> }`, for `<point>` `input`, `tool_call` and `output`, and expects `{ "result": <decision> }`, an APS decision: `{ "decision": "allow" }`, `{ "decision": "deny", "reason"?: "…", "policy_id"?: "…" }`, `{ "decision": "audit", "reason"?: "…" }` (or `redact` / `transform`, denied for now). No `result` is a failed evaluation.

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
| `step` | The model call within the run (0-based) |

## Where the policies come from

**Themis** (`../themis/CLAUDE.md`, Decisions) serves one bundle, `GET /v1/bundles/aether`, which the platform's OPA polls (locally docker compose's, `../infra/opa/config.yaml`). In it:

- **The base policies** (`../themis/policies/base`, `aether.base.<point>`), for every run: **input** denies a prompt with a private key (a PEM `PRIVATE KEY` block) in it; **tool_call** denies a tool named in `data.aether.policy.denied_tools` (empty) and arguments with a private key; **output** denies an answer with a private key.
- **Every published and deprecated policy set version**, each in its own namespace (`data.aether.sets.v_<version ID without dashes>`, moved there from the `policy` package its author wrote).
- **Which apply to whom**: an organization's and each project's published versions (`data.aether.scopes`), and each version's organization (`data.aether.index`).

`data.aether.aps.<point>.decision`, the decision Hephaestus asks for, is the dispatcher's (`aether/aps/decide.rego`): the strictest of the base policy's decision and those of the versions that apply to the run, from its metadata: the organization's sets, its project's, and the version its agent version pins (`policy_set_version_id`; denied when OPA doesn't know it or it's another organization's). `deny` over `redact` and `transform` over `audit` over `allow`; a set answering anything but an APS decision denies, a point a set doesn't define has no say. A set can only tighten what the base allows. Denials and audits from a set name it as `policy_id` (`themis:<policy set ID>/v<version>`), the base's `aether:base`.

A set's version is checked when it's published (Themis's own rules, `opa check --strict` without network builtins, its tests, each point evaluated once), so a broken set can't fail every run closed. `opa test themis/policies/base` runs the base policies' tests.

## Next steps

1. ~~**Pins**~~: built. An agent version pins an agent-scoped set's version (`policySetVersionId`, checked with Themis when it's created, on `agent-version.published`), and Hephaestus passes it as `policy_set_version_id`. Next: Iris's Policies pages (Themis's API) and choosing a pin on an agent version.
2. **`redact` and `transform`:** applied by the processor (to the prompt in `processLLMRequest`, to the output in `processOutputStep`) instead of denying.
3. **A denied tool call back to the agent** (as a tool error it can work around) instead of ending the run, once policies distinguish "never" from "not this".
4. **Policy beyond runs:** the models an organization or project may use, in Pylon (`docs/models.md`), and approvals that policy requires (`docs/tasks.md`, What needs approval).
5. **Langfuse:** decisions on the execution's trace (from the engine's `onAudit`).
6. **Large prompts:** every model call sends the whole prompt to OPA; if that's slow, send only what changed since the last call.

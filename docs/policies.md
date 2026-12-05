# Policies

How agent runs are checked against policy: the [Agent Policy Specification](https://agentpolicyspecification.github.io) (APS) in Hephaestus, decisions from OPA, and policies that Themis will own.

Status: **step 1 built** (Hephaestus enforces APS on every task execution and session turn, decisions from OPA, local policies in `../infra/opa/policies`). Themis, bundles, `redact` and `transform`, and policy elsewhere (Pylon's model choice, approvals) come next (Next steps, below).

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
| `policy_set_version_id` | The version's policy set; null until Themis |
| `task_id`, `top_level_task_id`, `execution_id` | Tasks only |
| `speaker` | Sessions only: `agent`, `facilitator` or `member` |
| `step` | The model call within the run (0-based) |

## Local policies

`../infra/opa/policies` (loaded by docker compose's OPA, reloaded when edited; `opa test infra/opa/policies` runs their tests):

- **input** denies a prompt with a private key (a PEM `PRIVATE KEY` block) in it.
- **tool_call** denies a tool named in `data.aether.policy.denied_tools` (everywhere) or `data.aether.policy.organizations.<organization ID>.denied_tools`, and arguments with a private key.
- **output** denies an answer with a private key.
- Everything else is allowed.

The lists are in `policy/data.json`, empty.

## Next steps

1. **Themis** (a service of its own): versioned Rego policy sets per organization and project, built into OPA bundles (`docs/events.md`: `policy-set-version.published`), which OPA pulls; an agent version references a policy set version (`policySetVersionId`, null today) and Hephaestus passes it on.
2. **`redact` and `transform`:** applied by the processor (to the prompt in `processLLMRequest`, to the output in `processOutputStep`) instead of denying.
3. **A denied tool call back to the agent** (as a tool error it can work around) instead of ending the run, once policies distinguish "never" from "not this".
4. **Policy beyond runs:** the models an organization or project may use, in Pylon (`docs/models.md`), and approvals that policy requires (`docs/tasks.md`, What needs approval).
5. **Langfuse:** decisions on the execution's trace (from the engine's `onAudit`).
6. **Large prompts:** every model call sends the whole prompt to OPA; if that's slow, send only what changed since the last call.

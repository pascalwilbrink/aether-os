# Calling agents with tokens

**Built, 2026-12-30** (Pistis, Krepis, Hephaestus, Pylon, Kerykes, Atlas, the e2e flow; the decisions below answer the open questions), with councils through the same kind of endpoint and a budget per key.

## Goal

Organizations call their agents from their own systems over AG-UI, with a token scoped to the whole organization or to one project.

## Tokens: service accounts and API keys (Pistis)

- **The credential:** an API key of a service account (`aos_…`), exchanged at Pistis's `/oidc/token` (`urn:aether-os:token-type:api-key`) for an access token.
- **Organization-wide:** the service account has an organization role in Polis.
- **One project:** either
  - (a) the service account has only project roles (Polis's project memberships), or
  - (b) the key carries a `projectId`, which Pistis adds as `project_id`, so Krepis limits the token to that project, as it does task tokens.
- **Optional agent list:** `agentIds` on the key, issued as an `agent_ids` claim, so the key can call only those agents.
- **Auditing:** `api-key.created` and `api-key.revoked` already go to Mnemon, and carry the key's `projectId` and `agentIds`.

Built as (b): `api_keys.project_id` and `agent_ids` (Pistis's migration `ApiKeyScopes`), set when the key is made (`POST …/api-keys` with `projectId` and `agentIds`, at most 50) and never changed. The exchange issues `project_id` and `agent_ids`; a key for a project the service account has no role in gets no token (`invalid_target`).

## The endpoint (Hephaestus, `libs/sessions`)

- Keep the session runs endpoint, `POST …/projects/{projectId}/sessions/{sessionId}/runs` (AG-UI `RunAgentInput`, server-sent events).
- Add a per-agent endpoint: `POST …/projects/{projectId}/agents/{agentId}/agui`. The AG-UI `threadId` is the session: opened on first use, continued after that.
- Reuse `SessionsService.startRun`, `SessionAgent` and `TurnWriter` unchanged.

Built (`AgentCallsController`): `SessionsService.openForAgentCall` opens the session whose ID is the `threadId` (a UUID, else 400) with the agent's published version pinned and the caller as `startedBy` (two first calls racing open it once), or continues it when the same caller opened it with the same agent; another caller's, another agent's, a council's or a meeting's is a 404. Then the run is a session's run like any. The caller's own token only (a task's or a session's is a 403); people with `agent:invoke` may call too. `agents.invoke` (60 a minute per caller) and `agents.invoke.organization` (300) limit it.

**Councils** (`POST …/projects/{projectId}/councils/{councilId}/agui`, the same controller, permission and limits): the `threadId` opens a council session (`SessionSubjects.pin` with the council: its published version, the facilitator's and the members', `../docs/councils.md`) or continues the caller's own with the same council; an agent's session, another council's or a meeting's is a 404. The facilitator answers and members speak through it, each with its own session token from Pistis. A token whose key names agents (`agent_ids`) calls no council (404): its members are other agents, and Pistis wouldn't give them session tokens anyway.

## A budget per key (Pylon)

- **The claim:** Pistis puts the key's ID on the tokens it exchanges for it (`api_key_id`) and copies it onto the service account's session tokens; Krepis reads it as `Principal.apiKeyId`.
- **Metering:** Pylon records it on every call (`model_calls.api_key_id`, migration `ApiKeyBudgets`); `GET …/usage?apiKeyId=` filters by it (repeated, up to 100) and `groupBy=api_key` groups by it.
- **The budget:** scope `api_key`, per calendar month (UTC), checked after a task tree's and before an agent's (the narrowest first). `GET`/`PUT /v1/organizations/{organizationId}/api-keys/{apiKeyId}/budget` (`org:read` / `org:manage`). Pylon doesn't know Pistis's keys: a limit for an ID no key has limits nothing, since calls carry their token's organization. A key's budget used up refuses its calls with `402 BUDGET_EXHAUSTED` (`budget.scope: api_key`), which the run reports as `RUN_ERROR` `BUDGET_EXHAUSTED`. Tasks never carry a key, so their budgets are as before.
- **Told:** Kerykes's `budget_threshold` for an `api_key` budget goes to the organization's owners and admins, linking its Users & accounts page.
- **Atlas:** each key's spend this month and its limit on the service account's page, set there.

## What changes

1. **Sessions started by a service account.** `startedBy` holds a service account's `sub`, and only that principal may continue the session.
2. **Pistis's session-token exchange from a service account's token** (`subject_token_type` access token, `sub_type: service_account`). It has the same claims as today: `project_id`, `session_id`, `agent_id`, `agent_version_id`, and `act` for Hephaestus.
3. **Permissions in Krepis:** a new project permission `agent:invoke` (`admin`, `approver`, `editor`). A service account's session token's `model:invoke` rests on it, as a person's rests on `session:use`. `Principal.agentIds` comes from `agent_ids`, and `AuthGuard` refuses a route's `:agentId` outside it with a 404. Pylon takes a service account's session token like a person's (`modelCallContext`).
4. **Rate limits:** per caller, as today; an `agents.invoke` named limit.

## Unchanged

- Policy checks (APS) on every model call, tool call and output.
- Pylon's metering and budgets (organization, project, agent), now with the key's beside them.
- Tool servers and skills of the pinned version.
- Traces in Jaeger and Langfuse.

## Open questions, decided

1. A key reaches every agent its role allows, unless it names some (`agentIds`).
2. The caller always names a project: sessions belong to one.
3. A budget per key, besides the project's and the agent's (built, A budget per key).
4. Councils through their own endpoint, `…/councils/{councilId}/agui` (built), never with a key naming agents.
6. Service accounts with `session:use` can list and read their own sessions on the session routes (the ones they started, as for people): intended.
5. Session turns keep the fixed 20 steps.

## Build order

1. Pistis: the `projectId` and `agentIds` fields on keys, and the session-token exchange from a service account's token.
2. Krepis: the permission and the `agent_ids` check.
3. Hephaestus: sessions started by a service account, and the per-agent AG-UI endpoint.
4. Atlas: making keys with a project and agents.
5. Docs and e2e tests.
6. Councils' endpoint; the key's budget (Pistis's `api_key_id`, Krepis, Pylon, Kerykes, Atlas); the e2e flow's step.

Tests: Krepis's `auth.guard.spec.ts` and `permissions.spec.ts`; Pistis's `test/service-accounts.e2e-spec.ts` (scoped keys, their tokens, service accounts' session tokens); Hephaestus's `test/agent-calls.e2e-spec.ts`; Pylon's `test/gateway.e2e-spec.ts` (a service account's session, a key's budget); Kerykes's `rules.spec.ts`; Atlas's `lib/api-keys.test.ts`. The e2e flow (`../e2e/src/flow.ts`, `calledWithApiKey`) makes a key limited to the project and the agent, exchanges it at Pistis and calls the agent once over AG-UI.

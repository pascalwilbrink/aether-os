# Calling agents with tokens

**Proposal, 2026-12-30.**

## Goal

Organizations call their agents from their own systems over AG-UI, with a token scoped to the whole organization or to one project.

## Tokens: service accounts and API keys (Pistis)

- **The credential:** an API key of a service account (`aos_…`), exchanged at Pistis's `/oidc/token` (`urn:aether-os:token-type:api-key`) for an access token.
- **Organization-wide:** the service account has an organization role in Polis.
- **One project:** either
  - (a) the service account has only project roles (Polis's project memberships), or
  - (b) the key carries a `projectId`, which Pistis adds as `project_id`, so Krepis limits the token to that project, as it does task tokens.
- **Optional agent list:** `agentIds` on the key, issued as an `agent_ids` claim, so the key can call only those agents.
- **Auditing:** `api-key.created` and `api-key.revoked` already go to Mnemon. Adding the project and agents to their payloads is open.

## The endpoint (Hephaestus, `libs/sessions`)

- Keep the session runs endpoint, `POST …/projects/{projectId}/sessions/{sessionId}/runs` (AG-UI `RunAgentInput`, server-sent events).
- Add a per-agent endpoint: `POST …/projects/{projectId}/agents/{agentId}/agui`. The AG-UI `threadId` is the session: opened on first use, continued after that.
- Reuse `SessionsService.startRun`, `SessionAgent` and `TurnWriter` unchanged.

## What changes

1. **Sessions started by a service account.** `startedBy` holds a service account's `sub`, and only that principal may continue the session.
2. **Pistis's session-token exchange from a service account's token** (`subject_token_type` access token, `sub_type: service_account`). It has the same claims as today: `project_id`, `session_id`, `agent_id`, `agent_version_id`, and `act` for Hephaestus.
3. **Permissions in Krepis:** either a new project permission `agent:invoke`, or `session:use` opened to service accounts. Either way, `model:invoke` is still needed (`editor` and above). If keys carry `agent_ids`, `AuthGuard` checks the route's `agentId` against them.
4. **Rate limits:** per caller, as today; an `agents.invoke` named limit.

## Unchanged

- Policy checks (APS) on every model call, tool call and output.
- Pylon's metering and budgets (organization, project, agent).
- Tool servers and skills of the pinned version.
- Traces in Jaeger and Langfuse.

## Open questions

1. Does a key reach every agent its role allows, or only the agents named on it?
2. Organization-level sessions without a project, or does the caller always name a project?
3. A budget per key in Pylon?
4. Councils through the same endpoint (`…/councils/{councilId}/agui`)?
5. Should session turns use the agent's own `runtime.maxSteps` instead of the fixed 20?

## Build order

1. Pistis: the `projectId` and `agentIds` fields on keys, and the session-token exchange from a service account's token.
2. Krepis: the permission and the `agent_ids` check.
3. Hephaestus: sessions started by a service account, and the per-agent AG-UI endpoint.
4. Atlas: making keys with a project and agents.
5. Docs and e2e tests.

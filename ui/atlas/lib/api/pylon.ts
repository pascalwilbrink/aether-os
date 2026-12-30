import "server-only";

import { config } from "../config";
import type { components } from "./generated/pylon-api";
import { all, call, type Page } from "./http";

/**
 * Pylon, the model gateway, for the Models & providers page: the catalogue
 * and usage, the organization's provider keys and its monthly budget (with
 * each project's and agent's spend; their limits are set in Iris). Types
 * generated from contracts/pylon.openapi.yaml (`pnpm generate:api`).
 */
export type Model = components["schemas"]["ModelResponse"];
export type ModelKey = components["schemas"]["ModelKeyResponse"];
export type UsageItem = components["schemas"]["UsageItem"];
export type Budget = components["schemas"]["BudgetResponse"];
export type SetModelKeyRequest = components["schemas"]["SetModelKeyRequest"];

/** The platform's model catalogue (any valid token), every status. */
export const listModels = (token: string) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<Model>>(config.pylonUrl, `/v1/models?${search}`, token);
  });

/** The organization's provider keys (which are set, never the key). */
export const listModelKeys = (token: string, organizationId: string) =>
  call<{ items: ModelKey[] }>(
    config.pylonUrl,
    `/v1/organizations/${organizationId}/model-keys`,
    token,
  ).then((list) => list.items);

/** The organization's usage per `provider/model` since `from`. */
export const usageByModel = (
  token: string,
  organizationId: string,
  from: Date,
) =>
  call<{ items: UsageItem[] }>(
    config.pylonUrl,
    `/v1/organizations/${organizationId}/usage?${new URLSearchParams({
      groupBy: "model",
      from: from.toISOString(),
    })}`,
    token,
  ).then((usage) => usage.items);

/**
 * What each task tree's calls cost (a top-level task and its subtasks),
 * 100 trees a request: the curator's extractions on the Skill evolution page.
 */
export async function usageByTaskTree(
  token: string,
  organizationId: string,
  taskTreeIds: readonly string[],
): Promise<UsageItem[]> {
  const items: UsageItem[] = [];
  for (let i = 0; i < taskTreeIds.length; i += 100) {
    const search = new URLSearchParams({ groupBy: "task_tree" });
    for (const id of taskTreeIds.slice(i, i + 100))
      search.append("taskTreeId", id);
    const usage = await call<{ items: UsageItem[] }>(
      config.pylonUrl,
      `/v1/organizations/${organizationId}/usage?${search}`,
      token,
    );
    items.push(...usage.items);
  }
  return items;
}

const organizationPath = (organizationId: string) =>
  `/v1/organizations/${organizationId}`;

/** Stores (or replaces) the organization's key for a provider (`org:secret:write`); never returned. */
export const setModelKey = (
  token: string,
  organizationId: string,
  provider: string,
  body: SetModelKeyRequest,
) =>
  call<ModelKey>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/model-keys/${provider}`,
    token,
    {
      method: "PUT",
      body,
    },
  );

export const deleteModelKey = (
  token: string,
  organizationId: string,
  provider: string,
) =>
  call<void>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/model-keys/${provider}`,
    token,
    {
      method: "DELETE",
    },
  );

/** The organization's budget this month: spent and its limit. */
export const getOrganizationBudget = (token: string, organizationId: string) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/budget`,
    token,
  );

/** Sets the organization's monthly limit, or removes it with null (`org:manage`). */
export const setOrganizationBudget = (
  token: string,
  organizationId: string,
  limitUsd: string | null,
) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/budget`,
    token,
    {
      method: "PUT",
      body: { limitUsd },
    },
  );

export const getProjectBudget = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/projects/${projectId}/budget`,
    token,
  );

export const getAgentBudget = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/agents/${agentId}/budget`,
    token,
  );

/**
 * An API key's budget this month (docs/agent-calls.md): what the agents
 * called with it spent, by Pistis's key ID (`org:read`).
 */
export const getApiKeyBudget = (
  token: string,
  organizationId: string,
  apiKeyId: string,
) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/api-keys/${apiKeyId}/budget`,
    token,
  );

/** Sets an API key's monthly limit, or removes it with null (`org:manage`). */
export const setApiKeyBudget = (
  token: string,
  organizationId: string,
  apiKeyId: string,
  limitUsd: string | null,
) =>
  call<Budget>(
    config.pylonUrl,
    `${organizationPath(organizationId)}/api-keys/${apiKeyId}/budget`,
    token,
    {
      method: "PUT",
      body: { limitUsd },
    },
  );

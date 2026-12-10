import "server-only";

import { config } from "../config";
import type { components } from "./generated/pylon-api";
import { all, call, type Page } from "./http";

/**
 * Pylon, the model gateway, read for the Models & providers page (Atlas
 * changes nothing there: keys and budgets are managed in Iris). Types
 * generated from contracts/pylon.openapi.yaml (`pnpm generate:api`).
 */
export type Model = components["schemas"]["ModelResponse"];
export type ModelKey = components["schemas"]["ModelKeyResponse"];
export type UsageItem = components["schemas"]["UsageItem"];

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
export const usageByModel = (token: string, organizationId: string, from: Date) =>
  call<{ items: UsageItem[] }>(
    config.pylonUrl,
    `/v1/organizations/${organizationId}/usage?${new URLSearchParams({
      groupBy: "model",
      from: from.toISOString(),
    })}`,
    token,
  ).then((usage) => usage.items);

import "server-only";

import { config } from "../config";
import type { components } from "./generated/hephaestus-api";
import { call } from "./http";

/**
 * Hephaestus, read for the organization's tool servers (MCP), which agent
 * versions take tools from. Types generated from
 * contracts/hephaestus.openapi.yaml (`pnpm generate:api`).
 */
export type ToolServer = components["schemas"]["ToolServerResponse"];

export const listToolServers = (token: string, organizationId: string) =>
  call<{ items: ToolServer[] }>(
    config.hephaestusUrl,
    `/v1/organizations/${organizationId}/tool-servers`,
    token,
  ).then((list) => list.items);

export type Task = components["schemas"]["TaskResponse"];
export type TaskStatus = components["schemas"]["TaskStatus"];

/**
 * A project's newest tasks, or only those with a status (one page, newest
 * first; `task:read`), for the Executions page.
 */
export const listRecentTasks = async (
  token: string,
  organizationId: string,
  projectId: string,
  { status, limit = 100 }: { status?: TaskStatus; limit?: number } = {},
) => {
  const search = new URLSearchParams({ limit: String(limit) });
  if (status) search.set("status", status);
  return (
    await call<{ items: Task[] }>(
      config.hephaestusUrl,
      `/v1/organizations/${organizationId}/projects/${projectId}/tasks?${search}`,
      token,
    )
  ).items;
};

import "server-only";

import { config } from "../config";
import type { components } from "./generated/hephaestus-api";
import { call } from "./http";

/**
 * Hephaestus: the organization's tool servers (MCP), which agent versions
 * take tools from, managed here (owners and admins, `org:manage`; their
 * credentials `org:secret:write`), and its tasks, read for the Executions
 * page. Types generated from contracts/hephaestus.openapi.yaml
 * (`pnpm generate:api`).
 */
export type ToolServer = components["schemas"]["ToolServerResponse"];
export type ToolSummary = components["schemas"]["ToolDescription"];

const toolServersOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/tool-servers`;

export const listToolServers = (token: string, organizationId: string) =>
  call<{ items: ToolServer[] }>(
    config.hephaestusUrl,
    toolServersOf(organizationId),
    token,
  ).then((list) => list.items);

export const getToolServer = (
  token: string,
  organizationId: string,
  toolServerId: string,
) =>
  call<ToolServer>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}`,
    token,
  );

export const createToolServer = (
  token: string,
  organizationId: string,
  body: components["schemas"]["CreateToolServerRequest"],
) =>
  call<ToolServer>(config.hephaestusUrl, toolServersOf(organizationId), token, {
    method: "POST",
    body,
  });

/** Its description, URL and authentication (the name stays); a new URL or authentication drops its credential. */
export const updateToolServer = (
  token: string,
  organizationId: string,
  toolServerId: string,
  body: components["schemas"]["UpdateToolServerRequest"],
) =>
  call<ToolServer>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}`,
    token,
    {
      method: "PUT",
      body,
    },
  );

export const deleteToolServer = (
  token: string,
  organizationId: string,
  toolServerId: string,
) =>
  call<void>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}`,
    token,
    {
      method: "DELETE",
    },
  );

/** Stored in OpenBao; never returned. */
export const setToolServerCredential = (
  token: string,
  organizationId: string,
  toolServerId: string,
  value: string,
) =>
  call<ToolServer>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}/credential`,
    token,
    {
      method: "PUT",
      body: { value },
    },
  );

export const deleteToolServerCredential = (
  token: string,
  organizationId: string,
  toolServerId: string,
) =>
  call<void>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}/credential`,
    token,
    {
      method: "DELETE",
    },
  );

/** What the server offers now (Hephaestus connects to it, so it can be slow or fail). */
export const listToolServerTools = (
  token: string,
  organizationId: string,
  toolServerId: string,
) =>
  call<{ items: ToolSummary[] }>(
    config.hephaestusUrl,
    `${toolServersOf(organizationId)}/${toolServerId}/tools`,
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

export type TaskTemplate = components["schemas"]["TaskTemplateResponse"];

/** A project's task templates, its own and the organization's (the curator's among them). */
export const listTaskTemplates = async (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  (
    await call<{ items: TaskTemplate[] }>(
      config.hephaestusUrl,
      `/v1/organizations/${organizationId}/task-templates?projectId=${projectId}&limit=100`,
      token,
    )
  ).items;

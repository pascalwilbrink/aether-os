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

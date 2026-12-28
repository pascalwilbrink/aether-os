import "server-only";

import { config } from "../config";
import type { components } from "./generated/proxenos-api";
import { call } from "./http";

/** Proxenos types, generated from ../contracts/proxenos.openapi.yaml. */
export type ProxenosSchemas = components["schemas"];
export type Repository = ProxenosSchemas["RepositoryResponse"];
export type RepositoryLink = ProxenosSchemas["RepositoryLinkResponse"];

type Page<T> = import("./http").Page<T>;

const proxenos = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.proxenosUrl, path, token, init);

const org = (organizationId: string) => `/v1/organizations/${organizationId}`;

/** The repositories the organization's installations cover (available ones, by full name). */
export const listRepositories = (token: string, organizationId: string) =>
  proxenos<Page<Repository>>(
    `${org(organizationId)}/repositories?limit=100`,
    token,
  );

// --- A project's repositories (`project:read`, `project:manage`) ---

const linksOf = (organizationId: string, projectId: string) =>
  `${org(organizationId)}/projects/${projectId}/repositories`;

export const listRepositoryLinks = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  proxenos<Page<RepositoryLink>>(
    `${linksOf(organizationId, projectId)}?limit=100`,
    token,
  );

export const linkRepository = (
  token: string,
  organizationId: string,
  projectId: string,
  repositoryId: string,
) =>
  proxenos<RepositoryLink>(linksOf(organizationId, projectId), token, {
    method: "POST",
    body: { repositoryId },
  });

export const unlinkRepository = (
  token: string,
  organizationId: string,
  projectId: string,
  linkId: string,
) =>
  proxenos<void>(`${linksOf(organizationId, projectId)}/${linkId}`, token, {
    method: "DELETE",
  });

// --- The organization's Recall.ai connection (Synaxis's notes bots) ---

export type RecallConnection = ProxenosSchemas["RecallConnection"];
export type RecallConnectionRequest =
  ProxenosSchemas["RecallConnectionRequest"];

const recallOf = (organizationId: string) =>
  `${org(organizationId)}/meeting-providers/recall`;

/** Whether Recall.ai is connected, its region, the key's last characters and the webhook URL to give Recall. */
export const getRecallConnection = (token: string, organizationId: string) =>
  proxenos<RecallConnection>(recallOf(organizationId), token);

/** Connects Recall.ai or replaces its key (`org:manage`); `If-Match` on the connection's version, 0 when none. */
export const setRecallConnection = (
  token: string,
  organizationId: string,
  version: number,
  body: RecallConnectionRequest,
) =>
  proxenos<RecallConnection>(recallOf(organizationId), token, {
    method: "PUT",
    body,
    headers: { "if-match": `"${version}"` },
  });

export const removeRecallConnection = (token: string, organizationId: string) =>
  proxenos<void>(recallOf(organizationId), token, { method: "DELETE" });

export { orUnavailable } from "./http";

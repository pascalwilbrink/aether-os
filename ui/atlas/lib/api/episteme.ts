import "server-only";

import { config } from "../config";
import type { components } from "./generated/episteme-api";
import { all, call, type Page } from "./http";

/**
 * Episteme's governed knowledge, as Atlas governs it: resources, their
 * stewards and scopes, versions and record, archiving. Writing, reviewing
 * and publishing versions is Iris's. Types generated from
 * contracts/episteme.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type KnowledgeResource = Schemas["KnowledgeResourceResponse"];
export type KnowledgeVersionSummary = Schemas["KnowledgeVersionSummary"];
export type KnowledgeAuditEntry = Schemas["KnowledgeAuditEntry"];
export type KnowledgeSteward = Schemas["KnowledgeSteward"];
export type KnowledgeScope = Schemas["KnowledgeScope"];

const resources = (organizationId: string) =>
  `/v1/organizations/${organizationId}/knowledge/resources`;
const resource = (organizationId: string, resourceId: string) =>
  `${resources(organizationId)}/${resourceId}`;
const ifMatch = (version: number) => ({ "if-match": `"${version}"` });

const paged = <T>(token: string, path: string, query: Record<string, string> = {}) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100", ...query });
    if (cursor) search.set("cursor", cursor);
    return call<Page<T>>(config.epistemeUrl, `${path}?${search}`, token);
  });

/**
 * Every resource of the organization (`org:knowledge:read`; owners and
 * admins read every project's): the archived ones only with `archived`.
 */
export const listKnowledgeResources = (
  token: string,
  organizationId: string,
  archived = false,
) =>
  paged<KnowledgeResource>(
    token,
    resources(organizationId),
    archived ? { status: "archived" } : {},
  );

export const getKnowledgeResource = (token: string, organizationId: string, resourceId: string) =>
  call<KnowledgeResource>(config.epistemeUrl, resource(organizationId, resourceId), token);

/** Its versions, newest first, without content. */
export const listKnowledgeVersions = (token: string, organizationId: string, resourceId: string) =>
  paged<KnowledgeVersionSummary>(token, `${resource(organizationId, resourceId)}/versions`);

/** Its record: every change, newest first. */
export const listKnowledgeAudit = (token: string, organizationId: string, resourceId: string) =>
  paged<KnowledgeAuditEntry>(token, `${resource(organizationId, resourceId)}/audit`);

/** Its stewards, all at once (at least one owner), on the version shown. */
export const setKnowledgeStewards = (
  token: string,
  organizationId: string,
  resourceId: string,
  stewards: KnowledgeSteward[],
  version: number,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/stewards`,
    token,
    { method: "PUT", body: { stewards }, headers: ifMatch(version) },
  );

/** Where it applies, all at once (none: wherever its owner is), on the version shown. */
export const setKnowledgeScopes = (
  token: string,
  organizationId: string,
  resourceId: string,
  scopes: KnowledgeScope[],
  version: number,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/scopes`,
    token,
    { method: "PUT", body: { scopes }, headers: ifMatch(version) },
  );

/** Archives it: no longer authoritative, its knowledge retired in Seshat. */
export const archiveKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  reason: string | null,
  version: number,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/archive`,
    token,
    { method: "POST", body: { reason }, headers: ifMatch(version) },
  );

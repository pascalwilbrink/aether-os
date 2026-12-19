import "server-only";

import { config } from "../config";
import type { components } from "./generated/episteme-api";
import { all, call, type Page } from "./http";

/**
 * Episteme: the organization's governed knowledge (policies, procedures,
 * runbooks, …), its versions, reviews, stewards and audit. Types generated
 * from contracts/episteme.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type KnowledgeResource = Schemas["KnowledgeResourceResponse"];
export type KnowledgeVersionSummary = Schemas["KnowledgeVersionSummary"];
export type KnowledgeVersion = Schemas["KnowledgeVersionResponse"];
export type KnowledgeVersionDiff = Schemas["KnowledgeVersionDiff"];
export type KnowledgeReview = Schemas["KnowledgeReviewResponse"];
export type KnowledgeAuditEntry = Schemas["KnowledgeAuditEntry"];
export type KnowledgeActor = Schemas["Actor"];
export type KnowledgeType = Schemas["KnowledgeType"];
export type KnowledgeScope = Schemas["KnowledgeScope"];
export type KnowledgeSteward = Schemas["KnowledgeSteward"];
export type KnowledgeDecision = Schemas["KnowledgeDecision"];
export type KnowledgeResourceCreate = Schemas["KnowledgeResourceCreateRequest"];
export type KnowledgeResourceUpdate = Schemas["KnowledgeResourceUpdateRequest"];

const resources = (organizationId: string) =>
  `/v1/organizations/${organizationId}/knowledge/resources`;
const resource = (organizationId: string, resourceId: string) =>
  `${resources(organizationId)}/${resourceId}`;
const version = (
  organizationId: string,
  resourceId: string,
  versionId: string,
) => `${resource(organizationId, resourceId)}/versions/${versionId}`;

const search = (cursor: string | null, params: Record<string, string> = {}) => {
  const query = new URLSearchParams({ limit: "100", ...params });
  if (cursor) query.set("cursor", cursor);
  return query.toString();
};

const ifMatch = (value: number) => ({ "if-match": `"${value}"` });

/** Every resource the person may read; archived ones only with `archived`. */
export const listKnowledgeResources = (
  token: string,
  organizationId: string,
  { archived = false }: { archived?: boolean } = {},
) =>
  all((cursor) =>
    call<Page<KnowledgeResource>>(
      config.epistemeUrl,
      `${resources(organizationId)}?${search(cursor, archived ? { status: "archived" } : {})}`,
      token,
    ),
  );

export const getKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    resource(organizationId, resourceId),
    token,
  );

/** A new resource with its first version, a draft. */
export const createKnowledgeResource = (
  token: string,
  organizationId: string,
  body: KnowledgeResourceCreate,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    resources(organizationId),
    token,
    { method: "POST", body },
  );

/** Its title, description and tags. `expected` is the resource's version as shown. */
export const updateKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  expected: number,
  body: KnowledgeResourceUpdate,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    resource(organizationId, resourceId),
    token,
    { method: "PUT", body, headers: ifMatch(expected) },
  );

export const setKnowledgeScopes = (
  token: string,
  organizationId: string,
  resourceId: string,
  expected: number,
  scopes: KnowledgeScope[],
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/scopes`,
    token,
    { method: "PUT", body: { scopes }, headers: ifMatch(expected) },
  );

export const setKnowledgeStewards = (
  token: string,
  organizationId: string,
  resourceId: string,
  expected: number,
  stewards: KnowledgeSteward[],
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/stewards`,
    token,
    { method: "PUT", body: { stewards }, headers: ifMatch(expected) },
  );

export const archiveKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  expected: number,
  reason: string | null,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/archive`,
    token,
    { method: "POST", body: { reason }, headers: ifMatch(expected) },
  );

/** Only one that was never published. */
export const deleteKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  expected: number,
) =>
  call<void>(config.epistemeUrl, resource(organizationId, resourceId), token, {
    method: "DELETE",
    headers: ifMatch(expected),
  });

/** Newest first, without their content. */
export const listKnowledgeVersions = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  all((cursor) =>
    call<Page<KnowledgeVersionSummary>>(
      config.epistemeUrl,
      `${resource(organizationId, resourceId)}/versions?${search(cursor)}`,
      token,
    ),
  );

export const getKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    version(organizationId, resourceId, versionId),
    token,
  );

/** A new draft; without `content`, `basedOnVersionId`'s content is copied (a restore). */
export const createKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: Schemas["KnowledgeVersionCreateRequest"],
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/versions`,
    token,
    { method: "POST", body },
  );

/** A draft's content. `revision` is the draft's as shown. */
export const updateKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  revision: number,
  body: Schemas["KnowledgeVersionUpdateRequest"],
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    version(organizationId, resourceId, versionId),
    token,
    { method: "PUT", body, headers: ifMatch(revision) },
  );

export const diffKnowledgeVersions = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  against: string,
) =>
  call<KnowledgeVersionDiff>(
    config.epistemeUrl,
    `${version(organizationId, resourceId, versionId)}/diff?against=${encodeURIComponent(against)}`,
    token,
  );

export const submitKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  revision: number,
  comment: string | null,
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    `${version(organizationId, resourceId, versionId)}/submit`,
    token,
    { method: "POST", body: { comment }, headers: ifMatch(revision) },
  );

export const withdrawKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    `${version(organizationId, resourceId, versionId)}/withdraw`,
    token,
    { method: "POST", body: {} },
  );

export const decideKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  decision: KnowledgeDecision,
  comment: string | null,
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    `${version(organizationId, resourceId, versionId)}/decisions`,
    token,
    { method: "POST", body: { decision, comment } },
  );

export const publishKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  call<KnowledgeVersion>(
    config.epistemeUrl,
    `${version(organizationId, resourceId, versionId)}/publish`,
    token,
    { method: "POST", body: {} },
  );

/** Each time a version was submitted, and what was decided. */
export const listKnowledgeReviews = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  all((cursor) =>
    call<Page<KnowledgeReview>>(
      config.epistemeUrl,
      `${version(organizationId, resourceId, versionId)}/reviews?${search(cursor)}`,
      token,
    ),
  );

/** Everything that happened to the resource, newest first (Episteme lists the oldest first). */
export const listKnowledgeAudit = async (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  (
    await all((cursor) =>
      call<Page<KnowledgeAuditEntry>>(
        config.epistemeUrl,
        `${resource(organizationId, resourceId)}/audit?${search(cursor)}`,
        token,
      ),
    )
  ).reverse();

import "server-only";

import { config } from "../config";
import type {
  Concept,
  ConceptSummary,
  EpistemeSchema,
  KnowledgeAuditEntry,
  KnowledgeResource,
  KnowledgeReview,
  KnowledgeVersion,
  KnowledgeVersionSummary,
} from "./index";
import { call } from "./http";

type Page<T> = { items: T[]; nextCursor: string | null };

const episteme = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.epistemeUrl, path, token, init);

const resourcesOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/knowledge/resources`;
const resourceOf = (organizationId: string, resourceId: string) =>
  `${resourcesOf(organizationId)}/${resourceId}`;
const versionOf = (
  organizationId: string,
  resourceId: string,
  versionId: string,
) => `${resourceOf(organizationId, resourceId)}/versions/${versionId}`;

/** `If-Match` with a resource's `version` or a draft's `revision`, as read. */
const ifMatch = (value: number | undefined) =>
  value === undefined ? undefined : { "if-match": `"${value}"` };

/** The list's filters (`listKnowledgeResources`). */
export interface ResourceFilter {
  knowledgeType?: string;
  status?: string;
  owner?: "organization" | "project" | "department";
  projectId?: string;
  departmentId?: string;
  stewardPersonId?: string;
  tag?: string;
  q?: string;
  cursor?: string;
}

/** Most recently updated first; archived ones only with `status=archived`. */
export function listKnowledgeResources(
  token: string,
  organizationId: string,
  filter: ResourceFilter = {},
) {
  const query = new URLSearchParams({ limit: "50" });
  for (const [name, value] of Object.entries(filter)) {
    if (value) query.set(name, value);
  }
  return episteme<Page<KnowledgeResource>>(
    `${resourcesOf(organizationId)}?${query}`,
    token,
  );
}

export const getKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
) => episteme<KnowledgeResource>(resourceOf(organizationId, resourceId), token);

/** A new resource with its first draft. */
export const createKnowledgeResource = (
  token: string,
  organizationId: string,
  body: EpistemeSchema<"KnowledgeResourceCreateRequest">,
) =>
  episteme<KnowledgeResource>(resourcesOf(organizationId), token, {
    method: "POST",
    body,
  });

export const updateKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeResourceUpdateRequest">,
  version?: number,
) =>
  episteme<KnowledgeResource>(resourceOf(organizationId, resourceId), token, {
    method: "PUT",
    body,
    headers: ifMatch(version),
  });

export const setKnowledgeScopes = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeScopesRequest">,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/scopes`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

export const setKnowledgeStewards = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeStewardsRequest">,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/stewards`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

export const archiveKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  reason: string | null,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/archive`,
    token,
    { method: "POST", body: { reason }, headers: ifMatch(version) },
  );

/** Only a resource that was never published. */
export const deleteKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  version?: number,
) =>
  episteme<void>(resourceOf(organizationId, resourceId), token, {
    method: "DELETE",
    headers: ifMatch(version),
  });

export const listKnowledgeAudit = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  episteme<Page<KnowledgeAuditEntry>>(
    `${resourceOf(organizationId, resourceId)}/audit?limit=100`,
    token,
  );

// --- Versions ---

/** Newest first, without content. */
export const listKnowledgeVersions = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  episteme<Page<KnowledgeVersionSummary>>(
    `${resourceOf(organizationId, resourceId)}/versions?limit=100`,
    token,
  );

export const getKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  episteme<KnowledgeVersion>(
    versionOf(organizationId, resourceId, versionId),
    token,
  );

/** A new draft: with content, or a restore of `basedOnVersionId` without. */
export const createKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeVersionCreateRequest">,
) =>
  episteme<KnowledgeVersion>(
    `${resourceOf(organizationId, resourceId)}/versions`,
    token,
    { method: "POST", body },
  );

/** A draft's content, edited in place. */
export const updateKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  body: EpistemeSchema<"KnowledgeVersionUpdateRequest">,
  revision?: number,
) =>
  episteme<KnowledgeVersion>(
    versionOf(organizationId, resourceId, versionId),
    token,
    { method: "PUT", body, headers: ifMatch(revision) },
  );

export const diffKnowledgeVersions = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  againstVersionId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeVersionDiff">>(
    `${versionOf(organizationId, resourceId, versionId)}/diff?against=${againstVersionId}`,
    token,
  );

export const submitKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  comment: string | null,
  revision?: number,
) =>
  episteme<KnowledgeVersion>(
    `${versionOf(organizationId, resourceId, versionId)}/submit`,
    token,
    { method: "POST", body: { comment }, headers: ifMatch(revision) },
  );

export const withdrawKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  comment: string | null,
) =>
  episteme<KnowledgeVersion>(
    `${versionOf(organizationId, resourceId, versionId)}/withdraw`,
    token,
    { method: "POST", body: { comment } },
  );

/** Approve, reject or ask for changes, on its open review. */
export const decideKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  body: EpistemeSchema<"KnowledgeDecisionRequest">,
  revision?: number,
) =>
  episteme<KnowledgeVersion>(
    `${versionOf(organizationId, resourceId, versionId)}/decisions`,
    token,
    { method: "POST", body, headers: ifMatch(revision) },
  );

/** Each time it was submitted, newest first, with its decisions. */
export const listKnowledgeReviews = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
) =>
  episteme<Page<KnowledgeReview>>(
    `${versionOf(organizationId, resourceId, versionId)}/reviews?limit=50`,
    token,
  );

export const publishKnowledgeVersion = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  comment: string | null,
) =>
  episteme<KnowledgeVersion>(
    `${versionOf(organizationId, resourceId, versionId)}/publish`,
    token,
    { method: "POST", body: { comment } },
  );

// --- Concepts (published only) ---

const conceptsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/concepts`;

/** The organization's published concepts the person can read, by preferred label (one page of 100). */
export function listConcepts(
  token: string,
  organizationId: string,
  filter: { label?: string; projectId?: string; departmentId?: string } = {},
) {
  const query = new URLSearchParams({ limit: "100" });
  for (const [name, value] of Object.entries(filter)) {
    if (value) query.set(name, value);
  }
  return episteme<Page<ConceptSummary>>(
    `${conceptsOf(organizationId)}?${query}`,
    token,
  );
}

/** A published concept with its broader, narrower and related concepts. */
export function getConcept(
  token: string,
  organizationId: string,
  resourceId: string,
) {
  return episteme<Concept>(
    `${conceptsOf(organizationId)}/${resourceId}`,
    token,
  );
}

/** A CSV glossary or a SKOS file (JSON-LD) as concept drafts (`POST …/concepts/imports`). */
export const importConcepts = (
  token: string,
  organizationId: string,
  body: EpistemeSchema<"ConceptImportRequest">,
) =>
  episteme<EpistemeSchema<"ConceptImportResponse">>(
    `${conceptsOf(organizationId)}/imports`,
    token,
    { method: "POST", body },
  );

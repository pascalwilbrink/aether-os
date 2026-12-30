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

/** Who may read it: the organization, or only those named (`PUT …/access`). */
export const setKnowledgeAccess = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeResourceAccess">,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/access`,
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

// --- Governance over time: schedules, supersession, relationships ---

/** How often it's reviewed and when it expires (`null` turns either off). */
export const setKnowledgeReviewSchedule = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeReviewScheduleRequest">,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/review-schedule`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

/** A person confirms the published version is still right; the next review is due an interval later. */
export const confirmKnowledgeReview = (
  token: string,
  organizationId: string,
  resourceId: string,
  comment: string | null,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/confirm-review`,
    token,
    { method: "POST", body: { comment } },
  );

/** Replaced by another published resource: no longer authoritative, only archived from then on. */
export const supersedeKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeSupersedeRequest">,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/supersede`,
    token,
    { method: "POST", body },
  );

export type KnowledgeRelationship = EpistemeSchema<"KnowledgeRelationship">;

/** Its links both ways, the ones to resources the person can't read left out. */
export const listKnowledgeRelationships = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeRelationshipList">>(
    `${resourceOf(organizationId, resourceId)}/relationships`,
    token,
  );

export const addKnowledgeRelationship = (
  token: string,
  organizationId: string,
  resourceId: string,
  body: EpistemeSchema<"KnowledgeRelationshipRequest">,
  version?: number,
) =>
  episteme<KnowledgeRelationship>(
    `${resourceOf(organizationId, resourceId)}/relationships`,
    token,
    { method: "POST", body, headers: ifMatch(version) },
  );

export const removeKnowledgeRelationship = (
  token: string,
  organizationId: string,
  resourceId: string,
  relationshipId: string,
) =>
  episteme<void>(
    `${resourceOf(organizationId, resourceId)}/relationships/${relationshipId}`,
    token,
    { method: "DELETE" },
  );

/** What depends on it, implements it, is part of it or derives from it, up to three links away. */
export const listKnowledgeDependents = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeDependents">>(
    `${resourceOf(organizationId, resourceId)}/dependents`,
    token,
  );

// --- Attachments (files in Loculus, on a version) ---

export type KnowledgeAttachment = EpistemeSchema<"KnowledgeAttachment">;

/** Max size of an attachment uploaded through Iris. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/**
 * Attaches a file to a draft with the person's token: declares it in
 * Episteme (which declares it in Loculus), sends the bytes to the signed
 * `PUT`, and completes it.
 */
export async function attachKnowledgeFile(
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  file: {
    fileName: string;
    contentType: string;
    bytes: Uint8Array<ArrayBuffer>;
  },
  revision?: number,
): Promise<KnowledgeAttachment> {
  const attachments = `${versionOf(organizationId, resourceId, versionId)}/attachments`;
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", file.bytes),
  );
  const sha256 = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const { attachment, upload } = await episteme<
    EpistemeSchema<"KnowledgeAttachmentCreated">
  >(attachments, token, {
    method: "POST",
    headers: ifMatch(revision),
    body: {
      fileName: file.fileName,
      contentType: file.contentType,
      sizeBytes: file.bytes.length,
      sha256,
    },
  });
  const uploaded = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: file.bytes,
    signal: AbortSignal.timeout(60_000),
  });
  if (!uploaded.ok) {
    throw new Error(
      `The file storage refused ${file.fileName} (HTTP ${uploaded.status})`,
    );
  }
  return episteme<KnowledgeAttachment>(
    `${attachments}/${attachment.id}/complete`,
    token,
    { method: "POST" },
  );
}

export const removeKnowledgeAttachment = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  attachmentId: string,
) =>
  episteme<void>(
    `${versionOf(organizationId, resourceId, versionId)}/attachments/${attachmentId}`,
    token,
    { method: "DELETE" },
  );

/** A fresh signed URL for an attachment (ready ones only). */
export const knowledgeAttachmentDownload = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  attachmentId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeAttachmentDownload">>(
    `${versionOf(organizationId, resourceId, versionId)}/attachments/${attachmentId}/download`,
    token,
  );

// --- Taxonomy, conversion and re-indexing ---

const knowledgeOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/knowledge`;

/** The organization's categories (governed in Atlas), parents first. */
export const listKnowledgeCategories = (
  token: string,
  organizationId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeCategoryList">>(
    `${knowledgeOf(organizationId)}/categories`,
    token,
  ).then((list) => list.items);

/** Each kind's metadata fields (governed in Atlas). */
export const listKnowledgeTypeSchemas = (
  token: string,
  organizationId: string,
) =>
  episteme<EpistemeSchema<"KnowledgeTypeSchemaList">>(
    `${knowledgeOf(organizationId)}/type-schemas`,
    token,
  ).then((list) => list.items);

/** A ready attachment's text as the draft's Markdown, replacing it or appended. */
export const convertKnowledgeAttachment = (
  token: string,
  organizationId: string,
  resourceId: string,
  versionId: string,
  attachmentId: string,
  mode: "replace" | "append",
  revision?: number,
) =>
  episteme<KnowledgeVersion>(
    `${versionOf(organizationId, resourceId, versionId)}/attachments/${attachmentId}/convert`,
    token,
    { method: "POST", body: { mode }, headers: ifMatch(revision) },
  );

/** Asks Seshat to index the published version again (its owners, or governors). */
export const reindexKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  version?: number,
) =>
  episteme<KnowledgeResource>(
    `${resourceOf(organizationId, resourceId)}/reindex`,
    token,
    { method: "POST", headers: ifMatch(version) },
  );

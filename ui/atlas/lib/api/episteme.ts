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

const paged = <T>(
  token: string,
  path: string,
  query: Record<string, string> = {},
) =>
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

/** Its versions, newest first, without content. */
export const listKnowledgeVersions = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  paged<KnowledgeVersionSummary>(
    token,
    `${resource(organizationId, resourceId)}/versions`,
  );

/** Its record: every change, newest first. */
export const listKnowledgeAudit = (
  token: string,
  organizationId: string,
  resourceId: string,
) =>
  paged<KnowledgeAuditEntry>(
    token,
    `${resource(organizationId, resourceId)}/audit`,
  );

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

// Concepts: the organization's vocabulary, overseen on the Vocabulary page.

export type ConceptSummary = Schemas["ConceptSummary"];
export type ConceptMiss = Schemas["ConceptMiss"];

const concepts = (organizationId: string) =>
  `/v1/organizations/${organizationId}/concepts`;

/** Every published concept the caller may read, by term (owners and admins: all). */
export const listConcepts = (token: string, organizationId: string) =>
  paged<ConceptSummary>(token, concepts(organizationId));

/** Terms agents looked up without a match in the last 90 days, the most asked first. */
export const listConceptMisses = (token: string, organizationId: string) =>
  call<Schemas["ConceptMissList"]>(
    config.epistemeUrl,
    `${concepts(organizationId)}/misses`,
    token,
  ).then((list) => list.items);

/** The SKOS export, as Episteme sends it (JSON-LD or Turtle), for Atlas's download route. */
export const exportConcepts = (
  token: string,
  organizationId: string,
  format: "jsonld" | "turtle",
) =>
  fetch(
    new URL(
      `${concepts(organizationId)}/export?format=${format}`,
      config.epistemeUrl,
    ),
    {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );

// Taxonomy (categories, metadata schemas per kind) and indexing, governed
// on the Taxonomy and Knowledge resources pages (`org:knowledge:govern`).

export type KnowledgeCategory = Schemas["KnowledgeCategory"];
export type KnowledgeTypeSchema = Schemas["KnowledgeTypeSchema"];
export type KnowledgeMetadataField = Schemas["KnowledgeMetadataField"];
export type KnowledgeIndexingEntry = Schemas["KnowledgeIndexingEntry"];
export type KnowledgeReviewRules = Schemas["KnowledgeReviewRules"];
export type KnowledgeReviewRulesRequest =
  Schemas["KnowledgeReviewRulesRequest"];

const knowledge = (organizationId: string) =>
  `/v1/organizations/${organizationId}/knowledge`;

/** Every category, parents first, with how many resources each holds. */
export const listKnowledgeCategories = (
  token: string,
  organizationId: string,
) =>
  call<Schemas["KnowledgeCategoryList"]>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/categories`,
    token,
  ).then((list) => list.items);

export const createKnowledgeCategory = (
  token: string,
  organizationId: string,
  body: Schemas["KnowledgeCategoryRequest"],
) =>
  call<KnowledgeCategory>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/categories`,
    token,
    {
      method: "POST",
      body,
    },
  );

export const updateKnowledgeCategory = (
  token: string,
  organizationId: string,
  categoryId: string,
  body: Schemas["KnowledgeCategoryRequest"],
  version: number,
) =>
  call<KnowledgeCategory>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/categories/${categoryId}`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

/** Only an empty one: no resources, no children (`CATEGORY_IN_USE`). */
export const deleteKnowledgeCategory = (
  token: string,
  organizationId: string,
  categoryId: string,
  version: number,
) =>
  call<void>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/categories/${categoryId}`,
    token,
    {
      method: "DELETE",
      headers: ifMatch(version),
    },
  );

/** The kinds that have a metadata schema, each with its fields. */
export const listKnowledgeTypeSchemas = (
  token: string,
  organizationId: string,
) =>
  call<Schemas["KnowledgeTypeSchemaList"]>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/type-schemas`,
    token,
  ).then((list) => list.items);

/** A kind's fields, all at once; `version` 0 for a kind without a schema yet. */
export const setKnowledgeTypeSchema = (
  token: string,
  organizationId: string,
  knowledgeType: string,
  fields: KnowledgeMetadataField[],
  version: number,
) =>
  call<KnowledgeTypeSchema>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/type-schemas/${knowledgeType}`,
    token,
    { method: "PUT", body: { fields }, headers: ifMatch(version) },
  );

export const deleteKnowledgeTypeSchema = (
  token: string,
  organizationId: string,
  knowledgeType: string,
) =>
  call<void>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/type-schemas/${knowledgeType}`,
    token,
    {
      method: "DELETE",
    },
  );

/** How each kind is reviewed, one entry per kind (the defaults where none was set). */
export const listKnowledgeReviewRules = (
  token: string,
  organizationId: string,
) =>
  call<Schemas["KnowledgeReviewRulesList"]>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/review-rules`,
    token,
  ).then((list) => list.items);

/** A kind's review rules from now on; `version` 0 for a kind on the defaults. */
export const setKnowledgeReviewRules = (
  token: string,
  organizationId: string,
  knowledgeType: string,
  body: KnowledgeReviewRulesRequest,
  version: number,
) =>
  call<KnowledgeReviewRules>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/review-rules/${knowledgeType}`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

/** Back to the defaults: one approval, the author may approve, agents may draft. */
export const deleteKnowledgeReviewRules = (
  token: string,
  organizationId: string,
  knowledgeType: string,
) =>
  call<void>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/review-rules/${knowledgeType}`,
    token,
    {
      method: "DELETE",
    },
  );

/** Published versions Seshat hasn't made searchable: failed, or still pending. */
export const listKnowledgeIndexing = (
  token: string,
  organizationId: string,
  status: "failed" | "pending",
) =>
  paged<KnowledgeIndexingEntry>(
    token,
    `${knowledge(organizationId)}/indexing`,
    { status },
  );

/** Asks Seshat to index the organization's knowledge again: the failed versions, or all. */
export const reindexKnowledge = (
  token: string,
  organizationId: string,
  only: "failed" | "all",
) =>
  call<Schemas["KnowledgeReindexResponse"]>(
    config.epistemeUrl,
    `${knowledge(organizationId)}/reindex`,
    token,
    { method: "POST", body: { only } },
  );

/** Asks Seshat to index one resource's published version again. */
export const reindexKnowledgeResource = (
  token: string,
  organizationId: string,
  resourceId: string,
  version: number,
) =>
  call<KnowledgeResource>(
    config.epistemeUrl,
    `${resource(organizationId, resourceId)}/reindex`,
    token,
    { method: "POST", headers: ifMatch(version) },
  );

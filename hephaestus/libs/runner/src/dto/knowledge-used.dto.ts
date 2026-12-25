import {
  createZodDto,
  zKnowledgeUsePage,
  zListTaskKnowledgeUsedPath,
  zListTaskKnowledgeUsedQuery,
} from '@hephaestus/core';

/** `:organizationId`, `:projectId` and `:taskId`. */
export class KnowledgeUsedParams extends createZodDto(
  zListTaskKnowledgeUsedPath,
) {}
export class ListKnowledgeUsedQuery extends createZodDto(
  zListTaskKnowledgeUsedQuery,
) {}
export class KnowledgeUsePage extends createZodDto(zKnowledgeUsePage) {}

import { Controller, Get, Param, Query } from '@nestjs/common';

import { RequirePermission, ZodSerializerDto } from '@episteme/core';

import {
  ConceptPage,
  ConceptParams,
  ConceptResponse,
  ListConceptsQuery,
  OrganizationParams,
} from './dto/knowledge.dto.js';
import { KnowledgeConceptsService } from './knowledge-concepts.service.js';

/**
 * Concepts' published versions (episteme/CLAUDE.md, Concepts): lookup by
 * label and one concept with its neighbours. The route checks the
 * organization (`org:read`); each concept is read under its owner's
 * permission, as resources are. Writing them is the resources API's.
 */
@Controller('organizations/:organizationId/concepts')
export class KnowledgeConceptsController {
  constructor(private readonly concepts: KnowledgeConceptsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptPage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListConceptsQuery,
  ) {
    return this.concepts.list(organizationId, query);
  }

  @Get(':resourceId')
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptResponse)
  get(@Param() { organizationId, resourceId }: ConceptParams) {
    return this.concepts.get(organizationId, resourceId);
  }
}

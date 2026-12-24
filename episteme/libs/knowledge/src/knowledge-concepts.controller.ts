import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';

import { RequirePermission, ZodSerializerDto } from '@episteme/core';

import {
  ConceptGraph,
  ConceptGraphQuery,
  ConceptImportRequest,
  ConceptImportResponse,
  ConceptMissesQuery,
  ConceptMissList,
  ConceptPage,
  ConceptParams,
  ConceptResponse,
  ExportConceptsQuery,
  ListConceptsQuery,
  OrganizationParams,
} from './dto/knowledge.dto.js';
import { KnowledgeConceptImportsService } from './knowledge-concept-imports.service.js';
import { KnowledgeConceptsService } from './knowledge-concepts.service.js';

/**
 * Concepts (episteme/CLAUDE.md, Concepts): lookup by label, one concept
 * with its neighbours and its neighbourhood, the SKOS export, glossary
 * imports into drafts, and the terms agents looked up without a match. The
 * route checks the organization (`org:read`); each concept is read (and
 * each draft made) under its owner's permission, as resources are. Fixed
 * paths come before `:resourceId`.
 */
@Controller('organizations/:organizationId/concepts')
export class KnowledgeConceptsController {
  constructor(
    private readonly concepts: KnowledgeConceptsService,
    private readonly imports: KnowledgeConceptImportsService,
  ) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptPage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListConceptsQuery,
  ) {
    return this.concepts.list(organizationId, query);
  }

  /** JSON-LD or Turtle, as text: not through the response serializer. */
  @Get('export')
  @RequirePermission('org:read')
  async export(
    @Param() { organizationId }: OrganizationParams,
    @Query() { format }: ExportConceptsQuery,
    @Res() response: Response,
  ) {
    const { contentType, body } = await this.concepts.export(
      organizationId,
      format,
    );
    response
      .status(200)
      .type(contentType)
      .setHeader(
        'content-disposition',
        `inline; filename="concepts.${format === 'turtle' ? 'ttl' : 'jsonld'}"`,
      );
    response.send(body);
  }

  @Post('imports')
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptImportResponse)
  import(
    @Param() { organizationId }: OrganizationParams,
    @Body() request: ConceptImportRequest,
  ) {
    return this.imports.import(organizationId, request);
  }

  @Get('misses')
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptMissList)
  misses(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ConceptMissesQuery,
  ) {
    return this.concepts.misses(organizationId, query);
  }

  @Get(':resourceId')
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptResponse)
  get(@Param() { organizationId, resourceId }: ConceptParams) {
    return this.concepts.get(organizationId, resourceId);
  }

  @Get(':resourceId/related')
  @RequirePermission('org:read')
  @ZodSerializerDto(ConceptGraph)
  graph(
    @Param() { organizationId, resourceId }: ConceptParams,
    @Query() { depth }: ConceptGraphQuery,
  ) {
    return this.concepts.graph(organizationId, resourceId, depth);
  }
}

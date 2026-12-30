import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  ETag,
  PlatformAccess,
  RequirePermission,
  ZodSerializerDto,
} from '@episteme/core';

import {
  CategoryList,
  CategoryParams,
  CategoryRequest,
  CategoryResponse,
  IndexingPage,
  IndexingQuery,
  OrganizationParams,
  ReadableRequest,
  ReadableResponse,
  ReindexRequest,
  ReviewRulesList,
  ReviewRulesParams,
  ReviewRulesRequest,
  ReviewRulesResponse,
  ReindexResponse,
  ResourceParams,
  ResourceResponse,
  TypeSchemaList,
  TypeSchemaParams,
  TypeSchemaRequest,
  TypeSchemaResponse,
} from './dto/knowledge.dto.js';
import { KnowledgeIndexingService } from './knowledge-indexing.service.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { KnowledgeReviewRulesService } from './knowledge-review-rules.service.js';
import { KnowledgeTaxonomyService } from './knowledge-taxonomy.service.js';

/**
 * The organization's taxonomy (categories, metadata schemas per type) and
 * indexing (what Seshat hasn't made searchable, re-indexing, which
 * resources a caller may read). The route
 * checks the organization (`org:read`); the services check `govern`.
 */
@Controller('organizations/:organizationId/knowledge')
export class KnowledgeTaxonomyController {
  constructor(
    private readonly taxonomy: KnowledgeTaxonomyService,
    private readonly indexing: KnowledgeIndexingService,
    private readonly resources: KnowledgeResourcesService,
    private readonly reviewRules: KnowledgeReviewRulesService,
  ) {}

  @Get('review-rules')
  @RequirePermission('org:read')
  @ZodSerializerDto(ReviewRulesList)
  listReviewRules(@Param() { organizationId }: OrganizationParams) {
    return this.reviewRules.list(organizationId);
  }

  @Put('review-rules/:knowledgeType')
  @RequirePermission('org:read')
  @ZodSerializerDto(ReviewRulesResponse)
  @ETag()
  setReviewRules(
    @Param() { organizationId, knowledgeType }: ReviewRulesParams,
    @Body() body: ReviewRulesRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.reviewRules.set(organizationId, knowledgeType, body, ifMatch);
  }

  @Delete('review-rules/:knowledgeType')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetReviewRules(
    @Param() { organizationId, knowledgeType }: ReviewRulesParams,
  ): Promise<void> {
    await this.reviewRules.reset(organizationId, knowledgeType);
  }

  /** Which of these resources the caller may read (Seshat asks with the caller's token). */
  @Post('readable')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(ReadableResponse)
  readable(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: ReadableRequest,
  ) {
    return this.resources.readableIds(organizationId, body.resourceIds);
  }

  @Get('categories')
  @RequirePermission('org:read')
  @ZodSerializerDto(CategoryList)
  listCategories(@Param() { organizationId }: OrganizationParams) {
    return this.taxonomy.listCategories(organizationId);
  }

  @Post('categories')
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(CategoryResponse)
  @ETag()
  createCategory(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: CategoryRequest,
  ) {
    return this.taxonomy.createCategory(organizationId, body);
  }

  @Put('categories/:categoryId')
  @RequirePermission('org:read')
  @ZodSerializerDto(CategoryResponse)
  @ETag()
  updateCategory(
    @Param() { organizationId, categoryId }: CategoryParams,
    @Body() body: CategoryRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.taxonomy.updateCategory(
      organizationId,
      categoryId,
      body,
      ifMatch,
    );
  }

  @Delete('categories/:categoryId')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCategory(
    @Param() { organizationId, categoryId }: CategoryParams,
    @Headers('if-match') ifMatch?: string,
  ): Promise<void> {
    await this.taxonomy.deleteCategory(organizationId, categoryId, ifMatch);
  }

  @Get('type-schemas')
  @RequirePermission('org:read')
  @ZodSerializerDto(TypeSchemaList)
  listSchemas(@Param() { organizationId }: OrganizationParams) {
    return this.taxonomy.listSchemas(organizationId);
  }

  @Put('type-schemas/:knowledgeType')
  @RequirePermission('org:read')
  @ZodSerializerDto(TypeSchemaResponse)
  @ETag()
  setSchema(
    @Param() { organizationId, knowledgeType }: TypeSchemaParams,
    @Body() body: TypeSchemaRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.taxonomy.setSchema(
      organizationId,
      knowledgeType,
      body,
      ifMatch,
    );
  }

  @Delete('type-schemas/:knowledgeType')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteSchema(
    @Param() { organizationId, knowledgeType }: TypeSchemaParams,
  ): Promise<void> {
    await this.taxonomy.deleteSchema(organizationId, knowledgeType);
  }

  @Get('indexing')
  @RequirePermission('org:read')
  @ZodSerializerDto(IndexingPage)
  listIndexing(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: IndexingQuery,
  ) {
    return this.indexing.listIndexing(organizationId, query);
  }

  @Post('reindex')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.ACCEPTED)
  @ZodSerializerDto(ReindexResponse)
  reindex(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: ReindexRequest,
  ) {
    return this.indexing.reindexOrganization(organizationId, body);
  }

  @Post('resources/:resourceId/reindex')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.ACCEPTED)
  @ZodSerializerDto(ResourceResponse)
  @ETag()
  reindexResource(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.indexing.reindexResource(organizationId, resourceId, ifMatch);
  }
}

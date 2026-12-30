import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  PlatformAccess,
  RequirePermission,
  Created,
  ZodSerializerDto,
  RATE_LIMITS,
  RateLimit,
  ETag,
} from '@seshat/core';

import { DocumentsService } from './documents.service.js';
import {
  CreateKnowledgeDocumentRequest,
  CreateKnowledgeItemRequest,
  ItemParams,
  KnowledgeItemPage,
  KnowledgeItemResponse,
  KnowledgeItemVersionPage,
  KnowledgeSearchResponse,
  ListKnowledgeItemsQuery,
  ListKnowledgeItemVersionsQuery,
  ListKnowledgeItemPassagesQuery,
  KnowledgePassagePage,
  ProjectParams,
  SearchKnowledgeRequest,
  UpdateKnowledgeDocumentRequest,
  UpdateKnowledgeItemRequest,
} from './dto/knowledge.dto.js';
import { EpistemeRestrictions } from './episteme-restrictions.js';
import { KnowledgeItemsService } from './knowledge-items.service.js';
import { KnowledgeSearchService } from './knowledge-search.service.js';

const IN_PROJECT = { project: 'projectId' };

/**
 * A project's knowledge, with its department's, which it reads but doesn't
 * change (../../../../docs/knowledge.md).
 */
@Controller('organizations/:organizationId/projects/:projectId/knowledge')
export class KnowledgeController {
  constructor(
    private readonly items: KnowledgeItemsService,
    private readonly documents: DocumentsService,
    private readonly searches: KnowledgeSearchService,
    private readonly restrictions: EpistemeRestrictions,
  ) {}

  @Post('items')
  @Created()
  // Everyone who writes, and session tokens, which only propose.
  @RequirePermission('knowledge:propose', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async create(
    @Param() { organizationId, projectId }: ProjectParams,
    @Body() body: CreateKnowledgeItemRequest,
  ) {
    return this.items.create(
      await this.items.projectScope(organizationId, projectId),
      body,
    );
  }

  @Get('items')
  @RequirePermission('knowledge:read', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemPage)
  async list(
    @Param() { organizationId, projectId }: ProjectParams,
    @Query() { type, status, sessionId, ...page }: ListKnowledgeItemsQuery,
  ) {
    const found = await this.items.list(
      await this.items.projectScope(organizationId, projectId),
      { type, status, sessionId },
      page,
    );
    return {
      ...found,
      items: await this.restrictions.filter(organizationId, found.items),
    };
  }

  @Get('items/:itemId')
  @RequirePermission('knowledge:read', IN_PROJECT)
  // Platform services read items too (Hephaestus pins them on tasks).
  @PlatformAccess('platform:read')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async findById(@Param() { organizationId, projectId, itemId }: ItemParams) {
    return this.restrictions.assertReadable(
      organizationId,
      await this.items.findById(
        await this.items.projectScope(organizationId, projectId),
        itemId,
      ),
    );
  }

  @Put('items/:itemId')
  @RequirePermission('knowledge:write', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async update(
    @Param() { organizationId, projectId, itemId }: ItemParams,
    @Body() body: UpdateKnowledgeItemRequest,
  ) {
    return this.items.update(
      await this.items.projectScope(organizationId, projectId),
      itemId,
      body,
    );
  }

  @Get('items/:itemId/versions')
  @RequirePermission('knowledge:read', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemVersionPage)
  async versions(
    @Param() { organizationId, projectId, itemId }: ItemParams,
    @Query() page: ListKnowledgeItemVersionsQuery,
  ) {
    const scope = await this.items.projectScope(organizationId, projectId);
    await this.restrictions.assertReadable(
      organizationId,
      await this.items.findById(scope, itemId),
    );
    return this.items.versionsOf(scope, itemId, page);
  }

  @Get('items/:itemId/passages')
  @RequirePermission('knowledge:read', IN_PROJECT)
  @ZodSerializerDto(KnowledgePassagePage)
  async passages(
    @Param() { organizationId, projectId, itemId }: ItemParams,
    @Query() page: ListKnowledgeItemPassagesQuery,
  ) {
    const scope = await this.items.projectScope(organizationId, projectId);
    await this.restrictions.assertReadable(
      organizationId,
      await this.items.findById(scope, itemId),
    );
    return this.items.passagesOf(scope, itemId, page);
  }

  @Post('items/:itemId/accept')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('knowledge:approve', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async accept(@Param() { organizationId, projectId, itemId }: ItemParams) {
    return this.items.accept(
      await this.items.projectScope(organizationId, projectId),
      itemId,
    );
  }

  @Post('items/:itemId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('knowledge:approve', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async reject(@Param() { organizationId, projectId, itemId }: ItemParams) {
    return this.items.reject(
      await this.items.projectScope(organizationId, projectId),
      itemId,
    );
  }

  @Post('items/:itemId/retire')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('knowledge:approve', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async retire(@Param() { organizationId, projectId, itemId }: ItemParams) {
    return this.items.retire(
      await this.items.projectScope(organizationId, projectId),
      itemId,
    );
  }

  @Post('documents')
  @Created(
    (item, path) =>
      `${path.replace(/\/documents$/, '/items')}/${String(item.id)}`,
  )
  @RequirePermission('knowledge:write', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  createDocument(
    @Param() { organizationId, projectId }: ProjectParams,
    @Body() body: CreateKnowledgeDocumentRequest,
  ) {
    return this.documents.create(organizationId, projectId, body);
  }

  @Put('documents/:itemId')
  @RequirePermission('knowledge:write', IN_PROJECT)
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  updateDocument(
    @Param() { organizationId, projectId, itemId }: ItemParams,
    @Body() body: UpdateKnowledgeDocumentRequest,
  ) {
    return this.documents.update(organizationId, projectId, itemId, body);
  }

  @Post('search')
  @RateLimit(...RATE_LIMITS.search)
  @HttpCode(HttpStatus.OK)
  @RequirePermission('knowledge:read', IN_PROJECT)
  @ZodSerializerDto(KnowledgeSearchResponse)
  async search(
    @Param() { organizationId, projectId }: ProjectParams,
    @Body() body: SearchKnowledgeRequest,
  ) {
    return this.searches.search(
      await this.items.projectScope(organizationId, projectId),
      body,
    );
  }
}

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

import {
  CreateKnowledgeItemRequest,
  DepartmentItemParams,
  DepartmentParams,
  KnowledgeItemPage,
  KnowledgeItemResponse,
  KnowledgeItemVersionPage,
  KnowledgeSearchResponse,
  ListDepartmentKnowledgeItemsQuery,
  ListKnowledgeItemVersionsQuery,
  SearchKnowledgeRequest,
  UpdateKnowledgeItemRequest,
} from './dto/knowledge.dto.js';
import { EpistemeRestrictions } from './episteme-restrictions.js';
import { KnowledgeItemsService } from './knowledge-items.service.js';
import { KnowledgeSearchService } from './knowledge-search.service.js';

/**
 * A department's knowledge: items every project in the department reads.
 * Organization owners and admins write and accept them
 * (`org:knowledge:write`); every member reads them (`org:read`).
 */
@Controller('organizations/:organizationId/departments/:departmentId/knowledge')
export class DepartmentKnowledgeController {
  constructor(
    private readonly items: KnowledgeItemsService,
    private readonly searches: KnowledgeSearchService,
    private readonly restrictions: EpistemeRestrictions,
  ) {}

  @Post('items')
  @Created()
  @RequirePermission('org:knowledge:write')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  create(
    @Param() { organizationId, departmentId }: DepartmentParams,
    @Body() body: CreateKnowledgeItemRequest,
  ) {
    return this.items.create(
      this.items.departmentScope(organizationId, departmentId),
      body,
    );
  }

  @Get('items')
  @RequirePermission('org:read')
  @ZodSerializerDto(KnowledgeItemPage)
  async list(
    @Param() { organizationId, departmentId }: DepartmentParams,
    @Query() { type, status, ...page }: ListDepartmentKnowledgeItemsQuery,
  ) {
    const found = await this.items.list(
      this.items.departmentScope(organizationId, departmentId),
      { type, status },
      page,
    );
    return {
      ...found,
      items: await this.restrictions.filter(organizationId, found.items),
    };
  }

  @Get('items/:itemId')
  @RequirePermission('org:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  async findById(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
  ) {
    return this.restrictions.assertReadable(
      organizationId,
      await this.items.findById(
        this.items.departmentScope(organizationId, departmentId),
        itemId,
      ),
    );
  }

  @Put('items/:itemId')
  @RequirePermission('org:knowledge:write')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  update(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
    @Body() body: UpdateKnowledgeItemRequest,
  ) {
    return this.items.update(
      this.items.departmentScope(organizationId, departmentId),
      itemId,
      body,
    );
  }

  @Get('items/:itemId/versions')
  @RequirePermission('org:read')
  @ZodSerializerDto(KnowledgeItemVersionPage)
  async versions(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
    @Query() page: ListKnowledgeItemVersionsQuery,
  ) {
    const scope = this.items.departmentScope(organizationId, departmentId);
    await this.restrictions.assertReadable(
      organizationId,
      await this.items.findById(scope, itemId),
    );
    return this.items.versionsOf(scope, itemId, page);
  }

  @Post('items/:itemId/accept')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:knowledge:write')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  accept(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
  ) {
    return this.items.accept(
      this.items.departmentScope(organizationId, departmentId),
      itemId,
    );
  }

  @Post('items/:itemId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:knowledge:write')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  reject(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
  ) {
    return this.items.reject(
      this.items.departmentScope(organizationId, departmentId),
      itemId,
    );
  }

  @Post('items/:itemId/retire')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:knowledge:write')
  @ZodSerializerDto(KnowledgeItemResponse)
  @ETag('revision')
  retire(
    @Param() { organizationId, departmentId, itemId }: DepartmentItemParams,
  ) {
    return this.items.retire(
      this.items.departmentScope(organizationId, departmentId),
      itemId,
    );
  }

  @Post('search')
  @RateLimit(...RATE_LIMITS.search)
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(KnowledgeSearchResponse)
  search(
    @Param() { organizationId, departmentId }: DepartmentParams,
    @Body() body: SearchKnowledgeRequest,
  ) {
    return this.searches.search(
      this.items.departmentScope(organizationId, departmentId),
      body,
    );
  }
}

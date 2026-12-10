import {
  Body,
  Controller,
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
  RequirePermission,
  Created,
  ZodSerializerDto,
  ETag,
} from '@ergon/core';

import {
  ListWorkActivityQuery,
  ListWorkExecutionsQuery,
  ListWorkItemsQuery,
  OrganizationParams,
  WorkActivityPage,
  WorkExecutionPage,
  WorkItemPage,
  WorkItemParams,
  WorkItemRequest,
  WorkItemResponse,
  WorkItemTransitionRequest,
  WorkItemUpdate,
} from './dto/work-item.dto.js';
import { WorkExecutionsService } from './work-executions.service.js';
import { WorkItemsService } from './work-items.service.js';

/**
 * Work items and their activity. The route only checks the organization
 * (`org:read`): whether the caller may read or change a work item depends on
 * its project, which `WorkAccess` checks.
 */
@Controller('organizations/:organizationId/work-items')
export class WorkItemsController {
  constructor(
    private readonly workItems: WorkItemsService,
    private readonly executions: WorkExecutionsService,
  ) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemPage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListWorkItemsQuery,
  ) {
    return this.workItems.list(organizationId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemResponse)
  @ETag()
  create(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: WorkItemRequest,
  ) {
    return this.workItems.create(organizationId, body);
  }

  @Get(':workItemId')
  // Kairos reads the work it starts an agent on as the automation
  // (docs/identity.md, Delegation), with `work:read` in the project.
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemResponse)
  @ETag()
  get(@Param() { organizationId, workItemId }: WorkItemParams) {
    return this.workItems.get(organizationId, workItemId);
  }

  @Put(':workItemId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemResponse)
  @ETag()
  update(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Body() body: WorkItemUpdate,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.workItems.update(organizationId, workItemId, body, ifMatch);
  }

  @Post(':workItemId/transitions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemResponse)
  @ETag()
  transition(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Body() body: WorkItemTransitionRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.workItems.transition(organizationId, workItemId, body, ifMatch);
  }

  @Get(':workItemId/activity')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkActivityPage)
  activity(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Query() query: ListWorkActivityQuery,
  ) {
    return this.workItems.listActivity(organizationId, workItemId, query);
  }

  @Get(':workItemId/executions')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkExecutionPage)
  executionsOf(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Query() query: ListWorkExecutionsQuery,
  ) {
    return this.executions.list(organizationId, workItemId, query);
  }
}

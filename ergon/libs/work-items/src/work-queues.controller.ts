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
  RequirePermission,
  ZodSerializerDto,
} from '@ergon/core';

import { OrganizationParams, WorkItemPage } from './dto/work-item.dto.js';
import {
  ListWorkQueueItemsQuery,
  ListWorkQueuesQuery,
  WorkQueuePage,
  WorkQueueParams,
  WorkQueueRequest,
  WorkQueueResponse,
  WorkQueueUpdate,
} from './dto/work-queue.dto.js';
import { WorkQueuesService } from './work-queues.service.js';

/**
 * Work queues. The route only checks the organization (`org:read`); the
 * queue's project decides the rest (`WorkAccess`), as for work items.
 */
@Controller('organizations/:organizationId/work-queues')
export class WorkQueuesController {
  constructor(private readonly queues: WorkQueuesService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkQueuePage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListWorkQueuesQuery,
  ) {
    return this.queues.list(organizationId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkQueueResponse)
  @ETag()
  create(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: WorkQueueRequest,
  ) {
    return this.queues.create(organizationId, body);
  }

  @Get(':queueId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkQueueResponse)
  @ETag()
  get(@Param() { organizationId, queueId }: WorkQueueParams) {
    return this.queues.get(organizationId, queueId);
  }

  @Put(':queueId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkQueueResponse)
  @ETag()
  update(
    @Param() { organizationId, queueId }: WorkQueueParams,
    @Body() body: WorkQueueUpdate,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.queues.update(organizationId, queueId, body, ifMatch);
  }

  @Delete(':queueId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('org:read')
  async remove(@Param() { organizationId, queueId }: WorkQueueParams) {
    await this.queues.remove(organizationId, queueId);
  }

  @Get(':queueId/items')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemPage)
  items(
    @Param() { organizationId, queueId }: WorkQueueParams,
    @Query() query: ListWorkQueueItemsQuery,
  ) {
    return this.queues.listItems(organizationId, queueId, query);
  }
}

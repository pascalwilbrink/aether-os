import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { Created, RequirePermission, ZodSerializerDto } from '@ergon/core';

import {
  HandoffParams,
  ListWorkHandoffsQuery,
  WorkHandoffPage,
  WorkHandoffRequest,
  WorkHandoffResolution,
  WorkHandoffResponse,
} from './dto/work-handoff.dto.js';
import { WorkItemParams } from './dto/work-item.dto.js';
import { WorkHandoffsService } from './work-handoffs.service.js';

/** Handoffs of a work item; `WorkAccess` checks its project. */
@Controller('organizations/:organizationId/work-items/:workItemId/handoffs')
export class WorkHandoffsController {
  constructor(private readonly handoffs: WorkHandoffsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffPage)
  list(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Query() query: ListWorkHandoffsQuery,
  ) {
    return this.handoffs.list(organizationId, workItemId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffResponse)
  request(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Body() body: WorkHandoffRequest,
  ) {
    return this.handoffs.request(organizationId, workItemId, body);
  }

  @Get(':handoffId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffResponse)
  get(@Param() { organizationId, workItemId, handoffId }: HandoffParams) {
    return this.handoffs.get(organizationId, workItemId, handoffId);
  }

  @Post(':handoffId/accept')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffResponse)
  accept(
    @Param() { organizationId, workItemId, handoffId }: HandoffParams,
    @Body() { comment }: WorkHandoffResolution,
  ) {
    return this.handoffs.resolve(
      organizationId,
      workItemId,
      handoffId,
      'accept',
      comment,
    );
  }

  @Post(':handoffId/decline')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffResponse)
  decline(
    @Param() { organizationId, workItemId, handoffId }: HandoffParams,
    @Body() { comment }: WorkHandoffResolution,
  ) {
    return this.handoffs.resolve(
      organizationId,
      workItemId,
      handoffId,
      'decline',
      comment,
    );
  }

  @Post(':handoffId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkHandoffResponse)
  cancel(
    @Param() { organizationId, workItemId, handoffId }: HandoffParams,
    @Body() { comment }: WorkHandoffResolution,
  ) {
    return this.handoffs.resolve(
      organizationId,
      workItemId,
      handoffId,
      'cancel',
      comment,
    );
  }
}

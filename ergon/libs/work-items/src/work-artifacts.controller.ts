import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import { Created, RequirePermission, ZodSerializerDto } from '@ergon/core';

import {
  ArtifactLinkParams,
  WorkArtifactLinkList,
  WorkArtifactLinkRequest,
  WorkArtifactLinkResponse,
} from './dto/work-artifact.dto.js';
import { WorkItemParams } from './dto/work-item.dto.js';
import { WorkArtifactsService } from './work-artifacts.service.js';

/** What belongs to a work item; `WorkAccess` checks its project. */
@Controller('organizations/:organizationId/work-items/:workItemId/artifacts')
export class WorkArtifactsController {
  constructor(private readonly artifacts: WorkArtifactsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkArtifactLinkList)
  list(@Param() { organizationId, workItemId }: WorkItemParams) {
    return this.artifacts.list(organizationId, workItemId);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkArtifactLinkResponse)
  link(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Body() body: WorkArtifactLinkRequest,
  ) {
    return this.artifacts.link(organizationId, workItemId, body);
  }

  @Delete(':linkId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('org:read')
  async unlink(
    @Param() { organizationId, workItemId, linkId }: ArtifactLinkParams,
  ) {
    await this.artifacts.unlink(organizationId, workItemId, linkId);
  }
}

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
} from '@kairos/core';

import { AutomationRunsService } from './automation-runs.service.js';
import { AutomationsService } from './automations.service.js';
import {
  AutomationPage,
  AutomationParams,
  AutomationRequest,
  AutomationResponse,
  AutomationRunPage,
  AutomationsParams,
  ListAutomationRunsQuery,
  ListAutomationsQuery,
} from './dto/automation.dto.js';

const IN_PROJECT = { project: 'projectId' };

/** A project's automations and their runs (docs/automations.md). */
@Controller('organizations/:organizationId/projects/:projectId/automations')
export class AutomationsController {
  constructor(
    private readonly automations: AutomationsService,
    private readonly runs: AutomationRunsService,
  ) {}

  @Get()
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(AutomationPage)
  list(
    @Param() { organizationId, projectId }: AutomationsParams,
    @Query() query: ListAutomationsQuery,
  ) {
    return this.automations.list(organizationId, projectId, query);
  }

  @Post()
  @Created()
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  create(
    @Param() { organizationId, projectId }: AutomationsParams,
    @Body() body: AutomationRequest,
    @Headers('authorization') authorization: string,
  ) {
    return this.automations.create(
      organizationId,
      projectId,
      body,
      bearerToken(authorization),
    );
  }

  @Get(':automationId')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  get(@Param() { organizationId, projectId, automationId }: AutomationParams) {
    return this.automations.get(organizationId, projectId, automationId);
  }

  @Put(':automationId')
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  update(
    @Param() { organizationId, projectId, automationId }: AutomationParams,
    @Body() body: AutomationRequest,
  ) {
    return this.automations.update(
      organizationId,
      projectId,
      automationId,
      body,
    );
  }

  @Post(':automationId/pause')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  pause(
    @Param() { organizationId, projectId, automationId }: AutomationParams,
  ) {
    return this.automations.pause(organizationId, projectId, automationId);
  }

  @Post(':automationId/resume')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  resume(
    @Param() { organizationId, projectId, automationId }: AutomationParams,
  ) {
    return this.automations.resume(organizationId, projectId, automationId);
  }

  @Post(':automationId/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(AutomationResponse)
  @ETag()
  archive(
    @Param() { organizationId, projectId, automationId }: AutomationParams,
    @Headers('authorization') authorization: string,
  ) {
    return this.automations.archive(
      organizationId,
      projectId,
      automationId,
      bearerToken(authorization),
    );
  }

  @Get(':automationId/runs')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(AutomationRunPage)
  listRuns(
    @Param() { organizationId, projectId, automationId }: AutomationParams,
    @Query() query: ListAutomationRunsQuery,
  ) {
    return this.runs.list(organizationId, projectId, automationId, query);
  }
}

/**
 * The caller's own token, passed on to Pistis and Polis for the
 * automation's own service account (the route is authenticated, so it's
 * there).
 */
export function bearerToken(authorization: string): string {
  return authorization.replace(/^Bearer\s+/i, '');
}

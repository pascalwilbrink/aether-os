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
  Created,
  CurrentPrincipal,
  ETag,
  type Principal,
  RequirePermission,
  ZodSerializerDto,
} from '@kairos/core';

import {
  ApprovalDecision,
  ListWorkflowRunsQuery,
  ListWorkflowsQuery,
  ListWorkflowVersionsQuery,
  StartWorkflowRunRequest,
  WorkflowPage,
  WorkflowParams,
  WorkflowRequest,
  WorkflowResponse,
  WorkflowRunDetail,
  WorkflowRunPage,
  WorkflowRunParams,
  WorkflowsParams,
  WorkflowStepParams,
  WorkflowVersionPage,
  WorkflowVersionParams,
  WorkflowVersionRequest,
  WorkflowVersionResponse,
} from './dto/workflow.dto.js';
import { bearerToken } from '../automations.controller.js';
import { WorkflowRunsService } from './workflow-runs.service.js';
import { WorkflowsService } from './workflows.service.js';

const IN_PROJECT = { project: 'projectId' };

/** A project's workflows, their versions and runs (docs/workflows.md). */
@Controller('organizations/:organizationId/projects/:projectId/workflows')
export class WorkflowsController {
  constructor(
    private readonly workflows: WorkflowsService,
    private readonly runs: WorkflowRunsService,
  ) {}

  @Get()
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowPage)
  list(
    @Param() { organizationId, projectId }: WorkflowsParams,
    @Query() query: ListWorkflowsQuery,
  ) {
    return this.workflows.list(organizationId, projectId, query);
  }

  @Post()
  @Created()
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowResponse)
  @ETag()
  create(
    @Param() { organizationId, projectId }: WorkflowsParams,
    @Body() body: WorkflowRequest,
  ) {
    return this.workflows.create(organizationId, projectId, body);
  }

  @Get(':workflowId')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowResponse)
  @ETag()
  get(@Param() { organizationId, projectId, workflowId }: WorkflowParams) {
    return this.workflows.get(organizationId, projectId, workflowId);
  }

  @Put(':workflowId')
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowResponse)
  @ETag()
  update(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Body() body: WorkflowRequest,
  ) {
    return this.workflows.update(organizationId, projectId, workflowId, body);
  }

  @Post(':workflowId/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowResponse)
  @ETag()
  archive(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Headers('authorization') authorization: string,
  ) {
    return this.workflows.archive(
      organizationId,
      projectId,
      workflowId,
      bearerToken(authorization),
    );
  }

  @Get(':workflowId/versions')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowVersionPage)
  listVersions(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Query() query: ListWorkflowVersionsQuery,
  ) {
    return this.workflows.listVersions(
      organizationId,
      projectId,
      workflowId,
      query,
    );
  }

  @Post(':workflowId/versions')
  @Created()
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowVersionResponse)
  @ETag()
  createVersion(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Body() body: WorkflowVersionRequest,
  ) {
    return this.workflows.createVersion(
      organizationId,
      projectId,
      workflowId,
      body,
    );
  }

  @Get(':workflowId/versions/:versionId')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowVersionResponse)
  @ETag()
  getVersion(
    @Param()
    { organizationId, projectId, workflowId, versionId }: WorkflowVersionParams,
  ) {
    return this.workflows.getVersion(
      organizationId,
      projectId,
      workflowId,
      versionId,
    );
  }

  @Put(':workflowId/versions/:versionId')
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowVersionResponse)
  @ETag()
  updateVersion(
    @Param()
    { organizationId, projectId, workflowId, versionId }: WorkflowVersionParams,
    @Body() body: WorkflowVersionRequest,
  ) {
    return this.workflows.updateVersion(
      organizationId,
      projectId,
      workflowId,
      versionId,
      body,
    );
  }

  @Post(':workflowId/versions/:versionId/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowVersionResponse)
  @ETag()
  publishVersion(
    @Param()
    { organizationId, projectId, workflowId, versionId }: WorkflowVersionParams,
  ) {
    return this.workflows.publishVersion(
      organizationId,
      projectId,
      workflowId,
      versionId,
    );
  }

  @Get(':workflowId/runs')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunPage)
  listRuns(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Query() query: ListWorkflowRunsQuery,
  ) {
    return this.runs.list(organizationId, projectId, workflowId, query);
  }

  /** Starts a run by hand (docs/workflows.md, Starting by hand). */
  @Post(':workflowId/runs')
  @Created()
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunDetail)
  @ETag()
  startRun(
    @Param() { organizationId, projectId, workflowId }: WorkflowParams,
    @Body() body: StartWorkflowRunRequest,
    @Headers('authorization') authorization: string,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.runs.startByHand(
      organizationId,
      projectId,
      workflowId,
      body,
      bearerToken(authorization),
      principal.sub,
    );
  }

  @Get(':workflowId/runs/:runId')
  @RequirePermission('automation:read', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunDetail)
  @ETag()
  getRun(
    @Param()
    { organizationId, projectId, workflowId, runId }: WorkflowRunParams,
  ) {
    return this.runs.get(organizationId, projectId, workflowId, runId);
  }

  @Post(':workflowId/runs/:runId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('automation:manage', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunDetail)
  @ETag()
  cancelRun(
    @Param()
    { organizationId, projectId, workflowId, runId }: WorkflowRunParams,
  ) {
    return this.runs.cancel(organizationId, projectId, workflowId, runId);
  }

  @Post(':workflowId/runs/:runId/steps/:stepRunId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('task:approve', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunDetail)
  @ETag()
  approve(
    @Param()
    {
      organizationId,
      projectId,
      workflowId,
      runId,
      stepRunId,
    }: WorkflowStepParams,
    @Body() body: ApprovalDecision,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.runs.decide(
      organizationId,
      projectId,
      workflowId,
      runId,
      stepRunId,
      {
        outcome: 'approved',
        decidedBy: principal.sub,
        comment: body.comment ?? null,
      },
    );
  }

  @Post(':workflowId/runs/:runId/steps/:stepRunId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('task:approve', IN_PROJECT)
  @ZodSerializerDto(WorkflowRunDetail)
  @ETag()
  reject(
    @Param()
    {
      organizationId,
      projectId,
      workflowId,
      runId,
      stepRunId,
    }: WorkflowStepParams,
    @Body() body: ApprovalDecision,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.runs.decide(
      organizationId,
      projectId,
      workflowId,
      runId,
      stepRunId,
      {
        outcome: 'rejected',
        decidedBy: principal.sub,
        comment: body.comment ?? null,
      },
    );
  }
}

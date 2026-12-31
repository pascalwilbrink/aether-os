import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@kairos/core';

import type { StepType, WorkflowDefinition } from './definitions.js';
import {
  WorkflowRunEntity,
  type WorkflowRunWorkContext,
} from './workflow-run.entity.js';
import {
  MAIN_PATH,
  WorkflowStepRunEntity,
  type StepLane,
} from './workflow-step-run.entity.js';
import { WorkflowVersionEntity } from './workflow-version.entity.js';
import { WorkflowEntity } from './workflow.entity.js';

/** What a run starts with (`WorkflowRunsService.start`). */
export interface NewRun {
  organizationId: string;
  projectId: string;
  /** The automation (and its run) that started it; null for a start by hand. */
  automationId: string | null;
  automationRunId: string | null;
  /** Who started it by hand; null when an automation did. */
  startedBy: string | null;
  /** The work it's for, when Ergon's work started it. */
  workContext: WorkflowRunWorkContext | null;
  serviceAccountId: string;
  repositoryLinkId: string | null;
  context: { kind: 'knowledge'; itemId: string }[];
  maxActiveTasks: number | null;
  fields: Record<string, string>;
  fromIssue: boolean;
}

@Injectable()
export class WorkflowMapper {
  toEntity(
    owner: { organizationId: string; projectId: string },
    request: ApiTypes.WorkflowRequest,
    createdBy: string,
    now: Date,
  ): WorkflowEntity {
    return Object.assign(new WorkflowEntity(), {
      id: uuidv7(),
      ...owner,
      name: request.name,
      description: request.description ?? '',
      status: 'active',
      publishedVersionId: null,
      latestVersion: 0,
      serviceAccountId: null,
      createdBy,
      createdAt: now,
      updatedAt: now,
      version: 1,
    } satisfies WorkflowEntity);
  }

  toResponse(entity: WorkflowEntity): ApiTypes.WorkflowResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      name: entity.name,
      description: entity.description,
      status: entity.status,
      publishedVersionId: entity.publishedVersionId,
      latestVersion: entity.latestVersion,
      serviceAccountId: entity.serviceAccountId,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toVersionEntity(
    workflow: WorkflowEntity,
    number: number,
    definition: WorkflowDefinition,
    createdBy: string,
    now: Date,
  ): WorkflowVersionEntity {
    return Object.assign(new WorkflowVersionEntity(), {
      id: uuidv7(),
      workflowId: workflow.id,
      organizationId: workflow.organizationId,
      projectId: workflow.projectId,
      number,
      status: 'draft',
      definition,
      createdBy,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
      version: 1,
    } satisfies WorkflowVersionEntity);
  }

  toVersionResponse(
    entity: WorkflowVersionEntity,
  ): ApiTypes.WorkflowVersionResponse {
    return {
      id: entity.id,
      workflowId: entity.workflowId,
      number: entity.number,
      status: entity.status,
      definition: entity.definition,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      publishedAt: entity.publishedAt?.toISOString() ?? null,
      version: entity.version,
    };
  }

  toRunEntity(
    version: WorkflowVersionEntity,
    run: NewRun,
    now: Date,
  ): WorkflowRunEntity {
    return Object.assign(new WorkflowRunEntity(), {
      id: uuidv7(),
      ...run,
      workItemId: run.workContext?.workItemId ?? null,
      workflowId: version.workflowId,
      workflowVersionId: version.id,
      workflowVersionNumber: version.number,
      status: 'running',
      currentStep: null,
      currentStepRunId: null,
      results: {},
      stepCount: 0,
      failure: null,
      createdAt: now,
      updatedAt: now,
      endedAt: null,
      version: 1,
    } satisfies WorkflowRunEntity);
  }

  toStepRunEntity(
    run: WorkflowRunEntity,
    key: string,
    type: StepType,
    now: Date,
    lane: StepLane = MAIN_PATH,
  ): WorkflowStepRunEntity {
    return Object.assign(new WorkflowStepRunEntity(), {
      id: uuidv7(),
      runId: run.id,
      organizationId: run.organizationId,
      sequence: run.stepCount,
      key,
      type,
      status: 'running',
      parentStepRunId: lane.parentStepRunId,
      branch: lane.branch,
      branches: null,
      taskId: null,
      result: null,
      wakeAt: null,
      event: null,
      eventCondition: null,
      startedAt: now,
      endedAt: null,
    } satisfies WorkflowStepRunEntity);
  }

  toRunResponse(entity: WorkflowRunEntity): ApiTypes.WorkflowRunResponse {
    return {
      id: entity.id,
      workflowId: entity.workflowId,
      workflowVersionId: entity.workflowVersionId,
      workflowVersionNumber: entity.workflowVersionNumber,
      automationId: entity.automationId,
      automationRunId: entity.automationRunId,
      startedBy: entity.startedBy,
      workItemId: entity.workItemId,
      status: entity.status,
      currentStep: entity.currentStep,
      serviceAccountId: entity.serviceAccountId,
      repositoryLinkId: entity.repositoryLinkId,
      failure: entity.failure,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      endedAt: entity.endedAt?.toISOString() ?? null,
      version: entity.version,
    };
  }

  toRunDetail(
    entity: WorkflowRunEntity,
    steps: WorkflowStepRunEntity[],
  ): ApiTypes.WorkflowRunDetail {
    return {
      ...this.toRunResponse(entity),
      steps: steps.map((step) => ({
        id: step.id,
        key: step.key,
        type: step.type,
        status: step.status,
        parentStepRunId: step.parentStepRunId,
        branch: step.branch,
        branches:
          step.branches?.map(({ key, status }) => ({ key, status })) ?? null,
        taskId: step.taskId,
        result: step.result,
        event: step.event
          ? { name: step.event, when: step.eventCondition }
          : null,
        wakeAt: step.wakeAt?.toISOString() ?? null,
        startedAt: step.startedAt.toISOString(),
        endedAt: step.endedAt?.toISOString() ?? null,
      })),
    };
  }
}

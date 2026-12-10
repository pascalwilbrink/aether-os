import { DomainError } from '@kairos/core';

export class WorkflowArchivedError extends DomainError {
  constructor(workflowId: string) {
    super(
      `Workflow ${workflowId} is archived and can't be changed.`,
      'WORKFLOW_ARCHIVED',
    );
  }
}

export class WorkflowVersionNotDraftError extends DomainError {
  constructor(versionId: string, status: string) {
    super(
      `Version ${versionId} is ${status}: only a draft can be changed or published.`,
      'WORKFLOW_VERSION_NOT_DRAFT',
    );
  }
}

export class WorkflowRunEndedError extends DomainError {
  constructor(runId: string, status: string) {
    super(`Workflow run ${runId} already ${status}.`, 'WORKFLOW_RUN_ENDED');
  }
}

export class WorkflowStepNotWaitingError extends DomainError {
  constructor(stepRunId: string) {
    super(
      `Step ${stepRunId} isn't waiting for a decision: it was decided, timed out, or its run ended.`,
      'WORKFLOW_STEP_NOT_WAITING',
    );
  }
}

export class WorkflowNotPublishedError extends DomainError {
  constructor(workflowId: string) {
    super(
      `Workflow ${workflowId} has no published version to start.`,
      'WORKFLOW_NOT_PUBLISHED',
    );
  }
}

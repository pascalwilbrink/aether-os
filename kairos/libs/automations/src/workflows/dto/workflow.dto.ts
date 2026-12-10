import { z } from 'zod';

import {
  createZodDto,
  zApprovalDecisionRequest,
  zApproveWorkflowStepPath,
  zGetWorkflowPath,
  zGetWorkflowRunPath,
  zGetWorkflowVersionPath,
  zListWorkflowRunsQuery,
  zListWorkflowsPath,
  zListWorkflowsQuery,
  zListWorkflowVersionsQuery,
  zStartWorkflowRunRequest,
  zWorkflowPage,
  zWorkflowRequest,
  zWorkflowResponse,
  zWorkflowRunDetail,
  zWorkflowRunPage,
  zWorkflowVersionPage,
  zWorkflowVersionRequest,
  zWorkflowVersionResponse,
} from '@kairos/core';

export class WorkflowRequest extends createZodDto(zWorkflowRequest) {}
export class WorkflowResponse extends createZodDto(zWorkflowResponse) {}
export class WorkflowPage extends createZodDto(zWorkflowPage) {}
export class WorkflowVersionRequest extends createZodDto(
  zWorkflowVersionRequest,
) {}
export class WorkflowVersionResponse extends createZodDto(
  zWorkflowVersionResponse,
) {}
export class WorkflowVersionPage extends createZodDto(zWorkflowVersionPage) {}
export class StartWorkflowRunRequest extends createZodDto(
  zStartWorkflowRunRequest,
) {}
export class WorkflowRunPage extends createZodDto(zWorkflowRunPage) {}
export class WorkflowRunDetail extends createZodDto(zWorkflowRunDetail) {}
/** The body is optional: none is no comment. */
export class ApprovalDecision extends createZodDto(
  z.preprocess((body) => body ?? {}, zApprovalDecisionRequest),
) {}

/** `:organizationId` and `:projectId`. */
export class WorkflowsParams extends createZodDto(zListWorkflowsPath) {}
/** … and `:workflowId`. */
export class WorkflowParams extends createZodDto(zGetWorkflowPath) {}
/** … and `:versionId`. */
export class WorkflowVersionParams extends createZodDto(
  zGetWorkflowVersionPath,
) {}
/** … and `:runId`. */
export class WorkflowRunParams extends createZodDto(zGetWorkflowRunPath) {}
/** … and `:stepRunId`. */
export class WorkflowStepParams extends createZodDto(
  zApproveWorkflowStepPath,
) {}

export class ListWorkflowsQuery extends createZodDto(zListWorkflowsQuery) {}
export class ListWorkflowVersionsQuery extends createZodDto(
  zListWorkflowVersionsQuery,
) {}
export class ListWorkflowRunsQuery extends createZodDto(
  zListWorkflowRunsQuery,
) {}

import "server-only";

import { config } from "../config";
import type { components } from "./generated/kairos-api";
import { call, type Page } from "./http";

/** Kairos types, generated from ../contracts/kairos.openapi.yaml. */
export type KairosSchemas = components["schemas"];
export type Automation = KairosSchemas["AutomationResponse"];
export type AutomationRequest = KairosSchemas["AutomationRequest"];
export type AutomationRun = KairosSchemas["AutomationRunResponse"];
export type Workflow = KairosSchemas["WorkflowResponse"];
export type WorkflowVersion = KairosSchemas["WorkflowVersionResponse"];
export type WorkflowDefinition = KairosSchemas["WorkflowDefinition"];
export type WorkflowStep = KairosSchemas["WorkflowStep"];
export type WorkflowCondition = KairosSchemas["Condition"];
export type WorkflowRun = KairosSchemas["WorkflowRunResponse"];
export type WorkflowRunDetail = KairosSchemas["WorkflowRunDetail"];
export type WorkflowStepRun = KairosSchemas["WorkflowStepRunResponse"];
export type StartWorkflowRunRequest = KairosSchemas["StartWorkflowRunRequest"];
export type AutomationEvent = KairosSchemas["AutomationEvent"];

const kairos = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.kairosUrl, path, token, init);

const automationsOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/automations`;

// --- A project's automations (`automation:read`, `automation:manage`) ---

export const listAutomations = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  kairos<Page<Automation>>(
    `${automationsOf(organizationId, projectId)}?limit=100`,
    token,
  );

export const getAutomation = (
  token: string,
  organizationId: string,
  projectId: string,
  automationId: string,
) =>
  kairos<Automation>(
    `${automationsOf(organizationId, projectId)}/${automationId}`,
    token,
  );

export const createAutomation = (
  token: string,
  organizationId: string,
  projectId: string,
  body: AutomationRequest,
) =>
  kairos<Automation>(automationsOf(organizationId, projectId), token, {
    method: "POST",
    body,
  });

export const updateAutomation = (
  token: string,
  organizationId: string,
  projectId: string,
  automationId: string,
  body: AutomationRequest,
) =>
  kairos<Automation>(
    `${automationsOf(organizationId, projectId)}/${automationId}`,
    token,
    { method: "PUT", body },
  );

/** `pause`, `resume` or `archive`. */
export const changeAutomationStatus = (
  token: string,
  organizationId: string,
  projectId: string,
  automationId: string,
  change: "pause" | "resume" | "archive",
) =>
  kairos<Automation>(
    `${automationsOf(organizationId, projectId)}/${automationId}/${change}`,
    token,
    {
      method: "POST",
    },
  );

/** Each time it fired, newest first. */
export const listAutomationRuns = (
  token: string,
  organizationId: string,
  projectId: string,
  automationId: string,
) =>
  kairos<Page<AutomationRun>>(
    `${automationsOf(organizationId, projectId)}/${automationId}/runs?limit=50`,
    token,
  );

// --- A project's workflows (docs/workflows.md; `automation:read`, `automation:manage`) ---

const workflowsOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/workflows`;

/** `If-Match` for a change to what was read at `version`. */
const ifMatch = (version: number) => ({ "if-match": `"${version}"` });

export const listWorkflows = (
  token: string,
  organizationId: string,
  projectId: string,
  status?: Workflow["status"],
) =>
  kairos<Page<Workflow>>(
    `${workflowsOf(organizationId, projectId)}?limit=100${status ? `&status=${status}` : ""}`,
    token,
  );

export const getWorkflow = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
) =>
  kairos<Workflow>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}`,
    token,
  );

export const createWorkflow = (
  token: string,
  organizationId: string,
  projectId: string,
  body: KairosSchemas["WorkflowRequest"],
) =>
  kairos<Workflow>(workflowsOf(organizationId, projectId), token, {
    method: "POST",
    body,
  });

export const updateWorkflow = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  version: number,
  body: KairosSchemas["WorkflowRequest"],
) =>
  kairos<Workflow>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

/** Archived workflows are never started again; their own service account is disabled. */
export const archiveWorkflow = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  version: number,
) =>
  kairos<Workflow>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/archive`,
    token,
    { method: "POST", headers: ifMatch(version) },
  );

/** Its versions, newest first. */
export const listWorkflowVersions = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
) =>
  kairos<Page<WorkflowVersion>>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/versions?limit=100`,
    token,
  );

/** A new draft. */
export const createWorkflowVersion = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  definition: WorkflowDefinition,
) =>
  kairos<WorkflowVersion>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/versions`,
    token,
    { method: "POST", body: { definition } },
  );

/** Replaces a draft's definition. */
export const updateWorkflowVersion = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  versionId: string,
  version: number,
  definition: WorkflowDefinition,
) =>
  kairos<WorkflowVersion>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/versions/${versionId}`,
    token,
    { method: "PUT", body: { definition }, headers: ifMatch(version) },
  );

/** Publishes a draft; the version published before is deprecated. */
export const publishWorkflowVersion = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  versionId: string,
  version: number,
) =>
  kairos<WorkflowVersion>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/versions/${versionId}/publish`,
    token,
    { method: "POST", headers: ifMatch(version) },
  );

/** Its runs, newest first. */
export const listWorkflowRuns = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
) =>
  kairos<Page<WorkflowRun>>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/runs?limit=50`,
    token,
  );

export const getWorkflowRun = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  runId: string,
) =>
  kairos<WorkflowRunDetail>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/runs/${runId}`,
    token,
  );

/** Starts the published version by hand; answers once every step that didn't have to wait has run. */
export const startWorkflowRun = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  body: StartWorkflowRunRequest,
) =>
  kairos<WorkflowRunDetail>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/runs`,
    token,
    { method: "POST", body },
  );

export const cancelWorkflowRun = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  runId: string,
  version: number,
) =>
  kairos<WorkflowRunDetail>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/runs/${runId}/cancel`,
    token,
    { method: "POST", headers: ifMatch(version) },
  );

/** Approves or rejects a waiting approval step (`task:approve`). */
export const decideWorkflowApproval = (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  runId: string,
  stepRunId: string,
  decision: "approve" | "reject",
  comment?: string,
) =>
  kairos<WorkflowRunDetail>(
    `${workflowsOf(organizationId, projectId)}/${workflowId}/runs/${runId}/steps/${stepRunId}/${decision}`,
    token,
    { method: "POST", body: comment ? { comment } : {} },
  );

/** The catalogue of events event steps (and event triggers) wait for. */
export const listAutomationEvents = (token: string) =>
  kairos<{ items: AutomationEvent[] }>("/v1/automation-events", token);

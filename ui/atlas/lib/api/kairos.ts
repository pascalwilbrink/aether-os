import "server-only";

import { config } from "../config";
import type { components } from "./generated/kairos-api";
import { all, call, type Page } from "./http";

/**
 * Kairos's workflows, their versions and runs, read for the Workflows page
 * (written, published, started and decided in Iris), and the automation a new
 * project starts with. Types generated from
 * contracts/kairos.openapi.yaml (`pnpm generate:api`).
 */
export type Workflow = components["schemas"]["WorkflowResponse"];
export type WorkflowVersion = components["schemas"]["WorkflowVersionResponse"];
export type WorkflowRun = components["schemas"]["WorkflowRunResponse"];

const workflows = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/workflows`;

/** Every workflow of a project, archived ones too (`automation:read`). */
export const listWorkflows = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<Workflow>>(
      config.kairosUrl,
      `${workflows(organizationId, projectId)}?${search}`,
      token,
    );
  });

/** A workflow's newest versions (one page, newest first). */
export const listRecentWorkflowVersions = async (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  limit = 20,
) =>
  (
    await call<Page<WorkflowVersion>>(
      config.kairosUrl,
      `${workflows(organizationId, projectId)}/${workflowId}/versions?limit=${limit}`,
      token,
    )
  ).items;

/** A workflow's newest runs, or only those with a status (one page, newest first). */
export const listRecentWorkflowRuns = async (
  token: string,
  organizationId: string,
  projectId: string,
  workflowId: string,
  {
    status,
    limit = 25,
  }: { status?: WorkflowRun["status"]; limit?: number } = {},
) => {
  const search = new URLSearchParams({ limit: String(limit) });
  if (status) search.set("status", status);
  return (
    await call<Page<WorkflowRun>>(
      config.kairosUrl,
      `${workflows(organizationId, projectId)}/${workflowId}/runs?${search}`,
      token,
    )
  ).items;
};

export type Automation = components["schemas"]["AutomationResponse"];
export type AutomationRun = components["schemas"]["AutomationRunResponse"];

const automations = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/automations`;

/** Every automation of a project, archived ones too (`automation:read`). */
export const listAutomations = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<Automation>>(
      config.kairosUrl,
      `${automations(organizationId, projectId)}?${search}`,
      token,
    );
  });

export type AutomationRequest = components["schemas"]["AutomationRequest"];

/** A new automation in a project (`automation:manage`). */
export const createAutomation = (
  token: string,
  organizationId: string,
  projectId: string,
  body: AutomationRequest,
) =>
  call<Automation>(
    config.kairosUrl,
    automations(organizationId, projectId),
    token,
    {
      method: "POST",
      body,
    },
  );

/** An automation's newest runs (one page, newest first). */
export const listRecentAutomationRuns = async (
  token: string,
  organizationId: string,
  projectId: string,
  automationId: string,
  limit = 20,
) =>
  (
    await call<Page<AutomationRun>>(
      config.kairosUrl,
      `${automations(organizationId, projectId)}/${automationId}/runs?limit=${limit}`,
      token,
    )
  ).items;

// This file is generated from kairos.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `automation.triggered`.
 */
export interface AutomationTriggered {
  automationId: string;
  runId: string;
  /**
   * The event that fired it, e.g. `github.issue.opened`, `ergon.work-assigned` or `schedule`.
   */
  triggerType: string;
  sourceEventId: string;
  /**
   * The GitHub webhook delivery; null for a work assignment or a schedule.
   */
  webhookDeliveryId: string | null;
}

/**
 * Payload of `workflow-run.approval-requested`.
 */
export interface WorkflowRunApprovalRequested {
  runId: string;
  workflowId: string;
  /**
   * The automation that started the run (Kerykes links its page); null for a start by hand.
   */
  automationId: string | null;
  stepRunId: string;
  stepKey: string;
  title: string;
  /**
   * When it stops waiting; null for no timeout.
   */
  timeoutAt: string | null;
}

/**
 * Payload of `workflow-run.ended`.
 */
export interface WorkflowRunEnded {
  runId: string;
  workflowId: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  /**
   * Why it failed (`STEP_FAILED`, `APPROVAL_REJECTED`, `APPROVAL_TIMED_OUT`, `EVENT_TIMED_OUT`, `END`, `STEP_LIMIT_REACHED`); null otherwise.
   */
  failureCode: string | null;
}

/**
 * Payload of `workflow-run.started`.
 */
export interface WorkflowRunStarted {
  runId: string;
  workflowId: string;
  workflowVersionId: string;
  /**
   * The automation that started it; null for a start by hand.
   */
  automationId: string | null;
  automationRunId: string | null;
  /**
   * Who started it by hand (their `sub`); null when an automation did.
   */
  startedBy: string | null;
  /**
   * The Ergon work item it's for, when Ergon's work started it.
   */
  workItemId: string | null;
}

/** Every Kairos event type, mapped to its payload. */
export interface KairosEventPayloads {
  'automation.triggered': AutomationTriggered;
  'workflow-run.approval-requested': WorkflowRunApprovalRequested;
  'workflow-run.ended': WorkflowRunEnded;
  'workflow-run.started': WorkflowRunStarted;
}

export type KairosEventType = keyof KairosEventPayloads;

/** Every Kairos event type in the spec. */
export const KAIROS_EVENT_TYPES = [
  'automation.triggered',
  'workflow-run.approval-requested',
  'workflow-run.ended',
  'workflow-run.started',
] as const satisfies readonly KairosEventType[];

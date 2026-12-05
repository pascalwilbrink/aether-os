import { z } from 'zod';

import type { PolicyRun } from './policy-checks.js';
import { traceDecision } from './policy-tracing.js';

/**
 * What the `approval` point decides on (../../docs/policies.md, Approvals):
 * one artifact of an execution that completed, before it becomes `final` or
 * a `draft`. Never its content.
 */
export interface ApprovalContext {
  artifact: {
    id: string;
    kind: string;
    title: string;
    primary: boolean;
    deliverableKey: string | null;
    /** For a `pull_request`: where it goes. */
    pullRequest?: { repository: string; branch: string; baseBranch: string };
  };
  task: {
    id: string;
    topLevelTaskId: string;
    parentTaskId: string | null;
    /** The kinds the task itself requires approval of (`*` for all). */
    reviewKinds: string[];
  };
  run: {
    organizationId: string;
    projectId: string;
    agentId: string;
    agentVersionId: string;
    policySetVersionId: string | null;
    executionId: string;
  };
}

export interface ApprovalDecision {
  /** Whether policy requires a person to approve the artifact. */
  required: boolean;
  decision:
    'allow' | 'audit' | 'require_approval' | 'deny' | 'evaluation_error';
  policyId: string | null;
  reason: string | null;
}

/**
 * Which artifacts policy requires approval of (Themis's `approval` point,
 * through OPA). It can only add to the task's own `review.artifactKinds`;
 * a policy that can't be evaluated requires approval (failing closed without
 * losing the work).
 */
export abstract class ApprovalPolicies {
  abstract decide(context: ApprovalContext): Promise<ApprovalDecision>;
}

/** `POLICY_DRIVER=none`: policy requires nothing. */
export class NoApprovalPolicies extends ApprovalPolicies {
  decide(): Promise<ApprovalDecision> {
    return Promise.resolve({
      required: false,
      decision: 'allow',
      policyId: null,
      reason: null,
    });
  }
}

const zApprovalDecision = z.object({
  decision: z.enum(['allow', 'audit', 'require_approval', 'deny']),
  reason: z.string().optional(),
  policy_id: z.string().optional(),
});

export const APPROVAL_POLICY_ID = 'opa:aether.approval';

/**
 * `POST <OPA_URL>/v1/data/aether/approval/decision` with the context as
 * `input` (snake_case, like APS's). `require_approval`, and `deny` (the
 * dispatcher's answer to a pin it can't use), require approval; so do OPA
 * not answering, no `result` and anything that isn't a decision. Every
 * decision but `allow` goes on the trace (`aps.decision`).
 */
export class OpaApprovalPolicies extends ApprovalPolicies {
  constructor(private readonly options: { url: string; timeoutMs: number }) {
    super();
  }

  async decide(context: ApprovalContext): Promise<ApprovalDecision> {
    const decision = await this.evaluate(context);
    if (decision.decision !== 'allow') {
      traceDecision(policyRunOf(context), {
        point: 'approval',
        decision: decision.decision,
        policyId: decision.policyId,
        reason: decision.reason,
      });
    }
    return decision;
  }

  private async evaluate(context: ApprovalContext): Promise<ApprovalDecision> {
    const failed = (why: string): ApprovalDecision => ({
      required: true,
      decision: 'evaluation_error',
      policyId: APPROVAL_POLICY_ID,
      reason: `The approval policy couldn't be evaluated (${why}), so the artifact needs approval.`,
    });
    let response: Response;
    try {
      response = await fetch(
        new URL('/v1/data/aether/approval/decision', this.options.url),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ input: approvalInput(context) }),
          signal: AbortSignal.timeout(this.options.timeoutMs),
          redirect: 'error',
        },
      );
    } catch (error) {
      return failed(`OPA didn't answer: ${(error as Error).message}`);
    }
    if (!response.ok) {
      return failed(`OPA answered HTTP ${response.status}`);
    }
    let body: { result?: unknown };
    try {
      body = (await response.json()) as { result?: unknown };
    } catch {
      return failed('OPA answered something that isn’t JSON');
    }
    if (body.result === undefined) {
      return failed('no decision at aether.approval.decision');
    }
    const parsed = zApprovalDecision.safeParse(body.result);
    if (!parsed.success) {
      return failed('the answer isn’t an approval decision');
    }
    const { decision, reason, policy_id } = parsed.data;
    return {
      required: decision === 'require_approval' || decision === 'deny',
      decision,
      policyId: policy_id ?? null,
      reason: reason ?? null,
    };
  }
}

/** The context as OPA's `input`. */
export function approvalInput(context: ApprovalContext): unknown {
  const { artifact, task, run } = context;
  return {
    artifact: {
      id: artifact.id,
      kind: artifact.kind,
      title: artifact.title,
      primary: artifact.primary,
      deliverable_key: artifact.deliverableKey,
      ...(artifact.pullRequest
        ? {
            repository: artifact.pullRequest.repository,
            branch: artifact.pullRequest.branch,
            base_branch: artifact.pullRequest.baseBranch,
          }
        : {}),
    },
    task: {
      id: task.id,
      top_level_task_id: task.topLevelTaskId,
      parent_task_id: task.parentTaskId,
      review_kinds: task.reviewKinds,
    },
    metadata: {
      organization_id: run.organizationId,
      project_id: run.projectId,
      agent_id: run.agentId,
      agent_version_id: run.agentVersionId,
      policy_set_version_id: run.policySetVersionId,
      task_id: task.id,
      top_level_task_id: task.topLevelTaskId,
      execution_id: run.executionId,
      timestamp: new Date().toISOString(),
    },
  };
}

function policyRunOf({ task, run }: ApprovalContext): PolicyRun {
  return {
    kind: 'task',
    organizationId: run.organizationId,
    projectId: run.projectId,
    agentId: run.agentId,
    agentVersionId: run.agentVersionId,
    policySetVersionId: run.policySetVersionId,
    sessionId: run.executionId,
    taskId: task.id,
    topLevelTaskId: task.topLevelTaskId,
    executionId: run.executionId,
  };
}

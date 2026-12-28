import { ApsEngine, type AuditRecord } from './aps/index.js';

import {
  ApsPolicyProcessor,
  type ApsPolicyProcessorOptions,
} from './aps-processor.js';
import { OpaDecisions, type OpaOptions } from './opa-policies.js';
import { traceDecision } from './policy-tracing.js';

export type InterceptionPoint = 'input' | 'tool_call' | 'output';

/**
 * What a run is, for the policy's `metadata` (docs/policies.md): a task's
 * execution or a session's turn, with its tenant and the agent version.
 * IDs only.
 */
export interface PolicyRun {
  kind: 'task' | 'session';
  organizationId: string;
  projectId: string;
  agentId: string;
  agentVersionId: string;
  /** The version's policy set (Themis); null until there is one. */
  policySetVersionId: string | null;
  /** APS's `session_id`: the execution for a task, the session for a session. */
  sessionId: string;
  taskId?: string;
  topLevelTaskId?: string;
  executionId?: string;
  /** In a council session, who speaks: the facilitator or a member. */
  speaker?: 'agent' | 'facilitator' | 'member';
  /**
   * What runs the agent (the version's `runtime.engine`): Mastra, or its
   * owner's Claude Code routine (../docs/routines.md). `mastra` when left out.
   */
  engine?: 'mastra' | 'routine';
}

/**
 * A decision worth recording (the engine's audit records without their
 * context, which holds prompts): a denial, an `audit`, or an evaluation that
 * failed.
 */
export interface PolicyDecisionRecord {
  /** An APS point, or `approval` (`ApprovalPolicies`). */
  point: InterceptionPoint | 'approval';
  decision: string;
  policyId: string | null;
  reason: string | null;
}

export type PolicyDecisionListener = (record: PolicyDecisionRecord) => void;

/**
 * Policy checks for agent runs (the Agent Policy Specification, `../CLAUDE.md`
 * step 6): a Mastra processor for one run, which puts every model call's
 * input, every tool call and every output through an `ApsEngine`, or null
 * when policies are off (`POLICY_DRIVER=none`).
 */
export abstract class PolicyChecks {
  abstract readonly enabled: boolean;

  abstract processorFor(
    run: PolicyRun,
    onDecision?: PolicyDecisionListener,
  ): ApsPolicyProcessor | null;
}

/** `POLICY_DRIVER=none`: nothing is checked. */
export class NoPolicyChecks extends PolicyChecks {
  readonly enabled = false;

  processorFor(): null {
    return null;
  }
}

/**
 * `POLICY_DRIVER=opa`: decisions from OPA (`OpaDecisions`), failing closed:
 * OPA unreachable, slow, without the policy or answering nonsense denies
 * (`on_error: deny`).
 */
export class OpaPolicyChecks extends PolicyChecks {
  readonly enabled = true;
  private readonly decisions: OpaDecisions;
  private readonly processorOptions: ApsPolicyProcessorOptions;

  constructor(options: OpaOptions & ApsPolicyProcessorOptions) {
    super();
    const { maxDeniedToolCalls, ...opa } = options;
    this.decisions = new OpaDecisions(opa);
    this.processorOptions = { maxDeniedToolCalls };
  }

  processorFor(
    run: PolicyRun,
    onDecision?: PolicyDecisionListener,
  ): ApsPolicyProcessor {
    const engine = new ApsEngine({
      policySet: { on_error: 'deny', ...this.decisions.policies() },
      onAudit: (record: AuditRecord) => {
        const decision: PolicyDecisionRecord = {
          point: record.interception_point,
          decision: record.decision,
          policyId: record.policy_id ?? null,
          reason: record.reason ?? null,
        };
        // On the run's trace (Jaeger, Langfuse), and to the caller's record.
        traceDecision(run, decision);
        onDecision?.(decision);
      },
    });
    return new ApsPolicyProcessor(engine, run, this.processorOptions);
  }
}

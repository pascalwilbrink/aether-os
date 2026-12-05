import {
  type AuditRecord,
  PolicyDenialError,
  PolicyEvaluationError,
} from './errors.js';
import type {
  Context,
  InputContext,
  InputPolicy,
  InterceptionPoint,
  OutputContext,
  OutputPolicy,
  PolicyDecision,
  ToolCallContext,
  ToolCallPolicy,
} from './types.js';

export type OnErrorBehavior = 'deny' | 'allow';

/** The policies to run at each interception point, in order. */
export interface PolicySet {
  /** A policy that throws: deny (the default, failing closed) or skip it. */
  on_error?: OnErrorBehavior;
  input?: InputPolicy[];
  tool_call?: ToolCallPolicy[];
  output?: OutputPolicy[];
}

export type AuditHandler = (record: AuditRecord) => void | Promise<void>;

export interface ApsEngineOptions {
  policySet: PolicySet;
  onAudit?: AuditHandler;
}

interface AnyPolicy {
  readonly id: string;
  evaluate(context: Context): Promise<PolicyDecision> | PolicyDecision;
}

/**
 * Runs a policy set's policies at an interception point, in order: a
 * `deny` throws `PolicyDenialError`; a policy that throws is a
 * `PolicyEvaluationError` (or skipped with `on_error: allow`); `audit`,
 * `redact` and `transform` are recorded through `onAudit` and evaluation
 * goes on (applying `redact` and `transform` is left to the caller).
 */
export class ApsEngine {
  private readonly policySet: PolicySet;
  private readonly onAudit: AuditHandler | undefined;

  constructor({ policySet, onAudit }: ApsEngineOptions) {
    this.policySet = policySet;
    this.onAudit = onAudit;
  }

  evaluateInput(context: InputContext): Promise<void> {
    return this.run(this.policySet.input ?? [], context, 'input');
  }

  evaluateToolCall(context: ToolCallContext): Promise<void> {
    return this.run(this.policySet.tool_call ?? [], context, 'tool_call');
  }

  evaluateOutput(context: OutputContext): Promise<void> {
    return this.run(this.policySet.output ?? [], context, 'output');
  }

  private async run(
    policies: readonly unknown[],
    context: Context,
    point: InterceptionPoint,
  ): Promise<void> {
    for (const policy of policies as AnyPolicy[]) {
      let decision: PolicyDecision;
      try {
        decision = await policy.evaluate(context);
      } catch (error) {
        if (error instanceof PolicyEvaluationError) {
          await this.audit(policy.id, 'evaluation_error', point, context, {
            reason: String(error.cause),
          });
        }
        if ((this.policySet.on_error ?? 'deny') === 'deny') {
          throw error instanceof PolicyEvaluationError
            ? error
            : new PolicyEvaluationError({
                policy_id: policy.id,
                interception_point: point,
                cause: error,
              });
        }
        continue;
      }

      switch (decision.decision) {
        case 'allow':
          break;
        case 'audit':
          await this.audit(policy.id, 'audit', point, context, decision);
          break;
        case 'deny':
          await this.audit(policy.id, 'deny', point, context, decision);
          throw new PolicyDenialError({
            policy_id: decision.policy_id ?? policy.id,
            interception_point: point,
            reason: decision.reason ?? 'Policy denied without reason',
          });
        default:
          // redact, transform: recorded; applying them is the caller's.
          await this.audit(policy.id, decision.decision, point, context, {});
      }
    }
  }

  private async audit(
    policyId: string,
    decision: string,
    point: InterceptionPoint,
    context: Context,
    { reason }: { reason?: string },
  ): Promise<void> {
    await this.onAudit?.({
      policy_id: policyId,
      decision,
      interception_point: point,
      reason,
      context,
      timestamp: new Date().toISOString(),
    });
  }
}

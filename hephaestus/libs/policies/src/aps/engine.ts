import { applyDecision } from './apply.js';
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
 * `PolicyEvaluationError` (or skipped with `on_error: allow`); `audit` is
 * recorded through `onAudit` and evaluation goes on; `redact` and
 * `transform` are recorded and applied to a copy of the context, which the
 * next policies see. Each `evaluate*` returns the context as the policies
 * left it (the one given when nothing changed it); what of it the caller
 * can carry over is the caller's to decide. A decision that can't be applied
 * (a bad path, pattern or value) is a denial that ends the run (`halt`).
 */
export class ApsEngine {
  private readonly policySet: PolicySet;
  private readonly onAudit: AuditHandler | undefined;

  constructor({ policySet, onAudit }: ApsEngineOptions) {
    this.policySet = policySet;
    this.onAudit = onAudit;
  }

  evaluateInput(context: InputContext): Promise<InputContext> {
    return this.run(this.policySet.input ?? [], context, 'input');
  }

  evaluateToolCall(context: ToolCallContext): Promise<ToolCallContext> {
    return this.run(this.policySet.tool_call ?? [], context, 'tool_call');
  }

  evaluateOutput(context: OutputContext): Promise<OutputContext> {
    return this.run(this.policySet.output ?? [], context, 'output');
  }

  private async run<C extends Context>(
    policies: readonly unknown[],
    original: C,
    point: InterceptionPoint,
  ): Promise<C> {
    let context = original;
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
            halt: decision.halt === true,
          });
        case 'redact':
        case 'transform':
          await this.audit(
            decision.policy_id ?? policy.id,
            decision.decision,
            point,
            context,
            {},
          );
          try {
            context = applyDecision(context, decision);
          } catch (error) {
            throw new PolicyDenialError({
              policy_id: decision.policy_id ?? policy.id,
              interception_point: point,
              reason: `The policy's ${decision.decision} can't be applied: ${(error as Error).message}`,
              halt: true,
            });
          }
          break;
        default:
          throw new PolicyEvaluationError({
            policy_id: policy.id,
            interception_point: point,
            cause: new Error(
              `'${String((decision as { decision?: unknown }).decision)}' isn't an APS decision`,
            ),
          });
      }
    }
    return context;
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

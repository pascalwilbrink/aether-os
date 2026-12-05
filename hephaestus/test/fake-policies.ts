import {
  ApprovalPolicies,
  type ApprovalContext,
  type ApprovalDecision,
} from '@hephaestus/policies';

/**
 * Themis's `approval` point without OPA: requires approval of the kinds in
 * `requiredKinds`, and records every context it was asked about.
 */
export class FakeApprovalPolicies extends ApprovalPolicies {
  readonly asked: ApprovalContext[] = [];
  requiredKinds: string[] = [];

  decide(context: ApprovalContext): Promise<ApprovalDecision> {
    this.asked.push(context);
    const required = this.requiredKinds.includes(context.artifact.kind);
    return Promise.resolve(
      required
        ? {
            required: true,
            decision: 'require_approval',
            policyId: 'themis:set-1/v1',
            reason: 'This needs a person.',
          }
        : { required: false, decision: 'allow', policyId: null, reason: null },
    );
  }
}

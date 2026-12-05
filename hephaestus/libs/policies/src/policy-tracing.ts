import { SpanStatusCode, trace, type Attributes } from '@opentelemetry/api';

import type { PolicyDecisionRecord, PolicyRun } from './policy-checks.js';

/** The span a decision is recorded as. */
export const DECISION_SPAN = 'aps.decision';

/**
 * Records a policy decision (anything but a plain `allow`) on the run's
 * trace (../../docs/policies.md, Records): a span `aps.decision` in the
 * active context, under the execution's span or the session's request, that
 * starts and ends at once. Jaeger shows it with the run; Langfuse as an
 * event beside the model and tool calls (the Collector lets `aps.*` spans
 * through), a denial or failed evaluation as a warning.
 *
 * What it carries: the point, the decision, the policy and its reason, and
 * the run's IDs. Never the context the policy saw (it holds prompts and
 * tool arguments). Without an OpenTelemetry SDK, nothing is recorded.
 */
export function traceDecision(
  run: PolicyRun,
  record: PolicyDecisionRecord,
): void {
  const warning =
    record.decision === 'deny' || record.decision === 'evaluation_error';
  const span = trace.getTracer('hephaestus').startSpan(DECISION_SPAN, {
    attributes: decisionAttributes(run, record, warning),
  });
  if (record.decision === 'evaluation_error') {
    // OPA unreachable or a broken answer: a failure of the platform, not
    // of the agent.
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: record.reason ?? 'Policy evaluation failed',
    });
  }
  span.end();
}

export function decisionAttributes(
  run: PolicyRun,
  record: PolicyDecisionRecord,
  warning: boolean,
): Attributes {
  const message = `${record.decision} at ${record.point}${
    record.reason ? `: ${record.reason}` : ''
  }`;
  return {
    'aps.interception_point': record.point,
    'aps.decision': record.decision,
    ...(record.policyId ? { 'aps.policy_id': record.policyId } : {}),
    ...(record.reason ? { 'aps.reason': record.reason } : {}),
    'aether.run.kind': run.kind,
    'aether.organization.id': run.organizationId,
    'aether.project.id': run.projectId,
    'aether.agent.id': run.agentId,
    'aether.agent.version.id': run.agentVersionId,
    ...(run.policySetVersionId
      ? { 'aether.policy_set.version.id': run.policySetVersionId }
      : {}),
    ...(run.taskId ? { 'aether.task.id': run.taskId } : {}),
    ...(run.executionId ? { 'aether.execution.id': run.executionId } : {}),
    ...(run.kind === 'session' ? { 'aether.session.id': run.sessionId } : {}),
    // Langfuse's mapping of OpenTelemetry spans: an event, its level and
    // message.
    'langfuse.observation.type': 'event',
    'langfuse.observation.level': warning ? 'WARNING' : 'DEFAULT',
    'langfuse.observation.status_message': message,
  };
}

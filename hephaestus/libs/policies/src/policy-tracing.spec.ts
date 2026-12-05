import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PolicyRun } from './policy-checks.js';
import { DECISION_SPAN, traceDecision } from './policy-tracing.js';

const run: PolicyRun = {
  kind: 'task',
  organizationId: 'org-1',
  projectId: 'project-1',
  agentId: 'agent-1',
  agentVersionId: 'version-1',
  policySetVersionId: 'set-version-1',
  sessionId: 'execution-1',
  taskId: 'task-1',
  topLevelTaskId: 'task-1',
  executionId: 'execution-1',
};

describe('traceDecision', () => {
  let exporter: InMemorySpanExporter;

  beforeEach(() => {
    exporter = new InMemorySpanExporter();
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable(),
    );
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })],
      }),
    );
  });

  afterEach(() => {
    trace.disable();
    context.disable();
  });

  it("records a denial under the run's span, as a Langfuse warning event", () => {
    const tracer = trace.getTracer('test');
    tracer.startActiveSpan('task.execution', (parent) => {
      traceDecision(run, {
        point: 'tool_call',
        decision: 'deny',
        policyId: 'no-shell',
        reason: 'No shell here.',
      });
      parent.end();
    });

    const spans = exporter.getFinishedSpans();
    const decision = spans.find((span) => span.name === DECISION_SPAN);
    const parent = spans.find((span) => span.name === 'task.execution');
    expect(decision?.parentSpanContext?.spanId).toBe(
      parent?.spanContext().spanId,
    );
    expect(decision?.spanContext().traceId).toBe(parent?.spanContext().traceId);
    expect(decision?.attributes).toEqual({
      'aps.interception_point': 'tool_call',
      'aps.decision': 'deny',
      'aps.policy_id': 'no-shell',
      'aps.reason': 'No shell here.',
      'aether.run.kind': 'task',
      'aether.organization.id': 'org-1',
      'aether.project.id': 'project-1',
      'aether.agent.id': 'agent-1',
      'aether.agent.version.id': 'version-1',
      'aether.policy_set.version.id': 'set-version-1',
      'aether.task.id': 'task-1',
      'aether.execution.id': 'execution-1',
      'langfuse.observation.type': 'event',
      'langfuse.observation.level': 'WARNING',
      'langfuse.observation.status_message':
        'deny at tool_call: No shell here.',
    });
    // A denial is the policy working, not an error of the trace.
    expect(decision?.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('records an audit at the default level, and a session by its ID', () => {
    traceDecision(
      {
        ...run,
        kind: 'session',
        sessionId: 'session-1',
        taskId: undefined,
        topLevelTaskId: undefined,
        executionId: undefined,
        policySetVersionId: null,
      },
      { point: 'input', decision: 'audit', policyId: null, reason: null },
    );

    const [span] = exporter.getFinishedSpans();
    expect(span.attributes).toMatchObject({
      'aps.decision': 'audit',
      'aether.session.id': 'session-1',
      'langfuse.observation.level': 'DEFAULT',
      'langfuse.observation.status_message': 'audit at input',
    });
    for (const key of [
      'aps.policy_id',
      'aps.reason',
      'aether.task.id',
      'aether.execution.id',
      'aether.policy_set.version.id',
    ]) {
      expect(span.attributes).not.toHaveProperty(key);
    }
  });

  it('marks a failed evaluation an error', () => {
    traceDecision(run, {
      point: 'output',
      decision: 'evaluation_error',
      policyId: null,
      reason: 'OPA did not answer',
    });

    const [span] = exporter.getFinishedSpans();
    expect(span.status).toEqual({
      code: SpanStatusCode.ERROR,
      message: 'OPA did not answer',
    });
    expect(span.attributes['langfuse.observation.level']).toBe('WARNING');
  });

  it('records nothing without an OpenTelemetry SDK', () => {
    trace.disable();
    expect(() =>
      traceDecision(run, {
        point: 'input',
        decision: 'deny',
        policyId: null,
        reason: null,
      }),
    ).not.toThrow();
    expect(exporter.getFinishedSpans()).toEqual([]);
  });
});

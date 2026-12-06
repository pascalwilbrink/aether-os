import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  APPROVAL_POLICY_ID,
  NoApprovalPolicies,
  OpaApprovalPolicies,
  type ApprovalContext,
} from './approval-policies.js';

/** OPA's data API: one scripted answer, every request recorded. */
class FakeOpa {
  readonly requests: { path: string; body: { input: unknown } }[] = [];
  status = 200;
  body = JSON.stringify({ result: { decision: 'allow' } });
  private server?: Server;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      let data = '';
      request.on('data', (chunk: Buffer) => (data += chunk.toString()));
      request.on('end', () => {
        this.requests.push({
          path: request.url ?? '',
          body: JSON.parse(data) as { input: unknown },
        });
        response.writeHead(this.status, { 'content-type': 'application/json' });
        response.end(this.body);
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, resolve));
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server!.close(() => resolve()));
  }
}

const CONTEXT: ApprovalContext = {
  artifact: {
    id: 'artifact-1',
    kind: 'pull_request',
    title: 'Fix the totals',
    primary: true,
    deliverableKey: null,
    pullRequest: {
      repository: 'acme/app',
      branch: 'aether/task-1',
      baseBranch: 'main',
    },
  },
  task: {
    id: 'task-1',
    topLevelTaskId: 'task-1',
    parentTaskId: null,
    reviewKinds: ['text'],
  },
  run: {
    organizationId: 'org-1',
    projectId: 'project-1',
    agentId: 'agent-1',
    agentVersionId: 'version-1',
    policySetVersionId: 'pin-1',
    executionId: 'execution-1',
  },
};

describe('OpaApprovalPolicies', () => {
  let opa: FakeOpa;
  let policies: OpaApprovalPolicies;
  const exporter = new InMemorySpanExporter();

  beforeAll(() => {
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })],
      }),
    );
  });

  afterAll(() => trace.disable());

  beforeEach(async () => {
    exporter.reset();
    opa = new FakeOpa();
    policies = new OpaApprovalPolicies({
      url: await opa.start(),
      timeoutMs: 2000,
    });
  });

  afterEach(() => opa.stop());

  it('asks the approval point with the artifact, the task and the run', async () => {
    await expect(policies.decide(CONTEXT)).resolves.toEqual({
      required: false,
      decision: 'allow',
      policyId: null,
      reason: null,
    });
    expect(opa.requests).toHaveLength(1);
    expect(opa.requests[0].path).toBe('/v1/data/aether/approval/decision');
    expect(opa.requests[0].body.input).toMatchObject({
      artifact: {
        id: 'artifact-1',
        kind: 'pull_request',
        primary: true,
        deliverable_key: null,
        repository: 'acme/app',
        branch: 'aether/task-1',
        base_branch: 'main',
      },
      task: {
        id: 'task-1',
        top_level_task_id: 'task-1',
        parent_task_id: null,
        review_kinds: ['text'],
      },
      metadata: {
        organization_id: 'org-1',
        project_id: 'project-1',
        agent_id: 'agent-1',
        agent_version_id: 'version-1',
        policy_set_version_id: 'pin-1',
        task_id: 'task-1',
        execution_id: 'execution-1',
      },
    });
    // An allow isn't on the trace.
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('requires approval when policy says so, and traces it', async () => {
    opa.body = JSON.stringify({
      result: {
        decision: 'require_approval',
        reason: 'Main needs a person.',
        policy_id: 'themis:set-1/v2',
      },
    });
    await expect(policies.decide(CONTEXT)).resolves.toEqual({
      required: true,
      decision: 'require_approval',
      policyId: 'themis:set-1/v2',
      reason: 'Main needs a person.',
    });
    const [span] = exporter.getFinishedSpans();
    expect(span.name).toBe('aps.decision');
    expect(span.attributes).toMatchObject({
      'aps.interception_point': 'approval',
      'aps.decision': 'require_approval',
      'aps.policy_id': 'themis:set-1/v2',
      'aether.task.id': 'task-1',
      'aether.execution.id': 'execution-1',
    });
  });

  it('takes an audit as no requirement', async () => {
    opa.body = JSON.stringify({
      result: { decision: 'audit', reason: 'Watched.' },
    });
    await expect(policies.decide(CONTEXT)).resolves.toMatchObject({
      required: false,
      decision: 'audit',
    });
  });

  it('takes a denial (a pin the dispatcher refuses) as requiring approval', async () => {
    opa.body = JSON.stringify({
      result: {
        decision: 'deny',
        reason: 'Unknown pin.',
        policy_id: 'aether:pin',
      },
    });
    await expect(policies.decide(CONTEXT)).resolves.toMatchObject({
      required: true,
      decision: 'deny',
      policyId: 'aether:pin',
    });
  });

  it.each([
    ['OPA failing', 500, JSON.stringify({})],
    ['no decision', 200, JSON.stringify({})],
    ['not JSON', 200, 'nope'],
    ['not a decision', 200, JSON.stringify({ result: { decision: 'redact' } })],
  ])('fails closed: %s requires approval', async (_, status, body) => {
    opa.status = status;
    opa.body = body;
    const decision = await policies.decide(CONTEXT);
    expect(decision).toMatchObject({
      required: true,
      decision: 'evaluation_error',
      policyId: APPROVAL_POLICY_ID,
    });
    expect(decision.reason).toContain('needs approval');
    expect(exporter.getFinishedSpans()[0].status.code).toBe(2);
  });

  it('fails closed when OPA is unreachable', async () => {
    const unreachable = new OpaApprovalPolicies({
      url: 'http://127.0.0.1:1',
      timeoutMs: 500,
    });
    await expect(unreachable.decide(CONTEXT)).resolves.toMatchObject({
      required: true,
      decision: 'evaluation_error',
    });
  });

  it('leaves out the pull request for other kinds', async () => {
    const { pullRequest: _, ...text } = CONTEXT.artifact;
    await policies.decide({ ...CONTEXT, artifact: { ...text, kind: 'text' } });
    expect(opa.requests[0].body.input).toMatchObject({
      artifact: { kind: 'text' },
    });
    expect(
      (opa.requests[0].body.input as { artifact: object }).artifact,
    ).not.toHaveProperty('base_branch');
  });
});

describe('NoApprovalPolicies', () => {
  it('requires nothing', async () => {
    await expect(new NoApprovalPolicies().decide()).resolves.toMatchObject({
      required: false,
    });
  });
});

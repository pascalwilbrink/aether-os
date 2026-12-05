import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  type ModelPolicyContext,
  ModelPolicyUnavailableError,
  OpaModelPolicies,
} from './model-policies.js';

const context: ModelPolicyContext = {
  model: {
    provider: 'openai',
    model: 'gpt-x',
    kind: 'chat',
    self_hosted: false,
  },
  metadata: {
    organization_id: 'org-1',
    project_id: 'project-1',
    agent_id: 'agent-1',
    agent_version_id: 'version-1',
    policy_set_version_id: null,
    task_id: 'task-1',
    top_level_task_id: 'task-1',
    execution_id: null,
    session_id: null,
    purpose: 'agent',
    timestamp: '2026-12-05T00:00:00Z',
  },
};

describe('OpaModelPolicies', () => {
  let server: Server;
  let url: string;
  let answer: { status: number; body: string };
  let received: { path?: string; body?: unknown };

  beforeEach(async () => {
    received = {};
    answer = { status: 200, body: '{"result":{"decision":"allow"}}' };
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        received = { path: req.url, body: JSON.parse(body) as unknown };
        res.writeHead(answer.status).end(answer.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const policies = () => new OpaModelPolicies({ url, timeoutMs: 2000 });

  it('asks aether.model.decision with the context as input', async () => {
    await expect(policies().decide(context)).resolves.toEqual({
      decision: 'allow',
    });
    expect(received).toEqual({
      path: '/v1/data/aether/model/decision',
      body: { input: context },
    });
  });

  it('returns a denial with its reason and policy', async () => {
    answer.body = JSON.stringify({
      result: {
        decision: 'deny',
        reason: 'EU models only.',
        policy_id: 'themis:set/v1',
      },
    });
    await expect(policies().decide(context)).resolves.toEqual({
      decision: 'deny',
      reason: 'EU models only.',
      policy_id: 'themis:set/v1',
    });
  });

  it.each([
    ['no decision', { status: 200, body: '{}' }, /no decision/],
    [
      'a decision it can’t give',
      { status: 200, body: '{"result":{"decision":"redact"}}' },
      /allow, audit or deny/,
    ],
    ['an error', { status: 500, body: 'boom' }, /HTTP 500/],
    ['not JSON', { status: 200, body: 'nope' }, /isn't JSON/],
  ])('fails closed on %s', async (_name, given, message) => {
    answer = given;
    const decided = policies().decide(context);
    await expect(decided).rejects.toBeInstanceOf(ModelPolicyUnavailableError);
    await expect(decided).rejects.toThrow(message);
  });

  it('fails closed when OPA isn’t there', async () => {
    await expect(
      new OpaModelPolicies({
        url: 'http://127.0.0.1:1',
        timeoutMs: 2000,
      }).decide(context),
    ).rejects.toBeInstanceOf(ModelPolicyUnavailableError);
  });
});

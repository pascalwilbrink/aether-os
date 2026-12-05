import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { PolicyEvaluationError } from './aps/index.js';

import { OpaDecisions } from './opa-policies.js';

/** OPA's data API, answering from a script and recording what it was asked. */
class FakeOpa {
  readonly requests: { path: string; body: unknown }[] = [];
  answer: (path: string) => { status: number; body: string } = () => ({
    status: 200,
    body: JSON.stringify({ result: { decision: 'allow' } }),
  });
  private server?: Server;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      let data = '';
      request.on('data', (chunk: Buffer) => (data += chunk.toString()));
      request.on('end', () => {
        const path = request.url ?? '';
        this.requests.push({ path, body: JSON.parse(data || 'null') });
        const { status, body } = this.answer(path);
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(body);
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, resolve));
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server!.close(() => resolve()));
  }
}

const CONTEXT = {
  tool_name: 'shell',
  arguments: { command: 'ls' },
  calling_message: { role: 'assistant', content: '' },
  metadata: {
    agent_id: 'agent-1',
    session_id: 'execution-1',
    timestamp: '2026-12-02T00:00:00.000Z',
  },
};

describe('OpaDecisions', () => {
  let opa: FakeOpa;
  let decisions: OpaDecisions;

  beforeEach(async () => {
    opa = new FakeOpa();
    decisions = new OpaDecisions({ url: await opa.start(), timeoutMs: 2000 });
  });

  afterEach(() => opa.stop());

  const answer = (result: unknown, status = 200) => {
    opa.answer = () => ({
      status,
      body: JSON.stringify(result === undefined ? {} : { result }),
    });
  };

  it("asks the point's decision with the context as input", async () => {
    await expect(decisions.decide('tool_call', CONTEXT)).resolves.toEqual({
      decision: 'allow',
    });
    expect(opa.requests).toEqual([
      {
        path: '/v1/data/aether/aps/tool_call/decision',
        body: { input: CONTEXT },
      },
    ]);
  });

  it('passes denials and audits on', async () => {
    answer({ decision: 'deny', reason: 'No shell.' });
    await expect(decisions.decide('tool_call', CONTEXT)).resolves.toEqual({
      decision: 'deny',
      reason: 'No shell.',
    });
    answer({ decision: 'audit', reason: 'Look.' });
    await expect(decisions.decide('input', CONTEXT)).resolves.toEqual({
      decision: 'audit',
      reason: 'Look.',
    });
  });

  it('passes redact, transform and halting denials on', async () => {
    const redact = {
      decision: 'redact',
      redactions: [{ field: 'messages.*.content', strategy: 'mask' }],
    };
    answer(redact);
    await expect(decisions.decide('input', CONTEXT)).resolves.toEqual(redact);
    const transform = {
      decision: 'transform',
      transformation: {
        operations: [{ op: 'set', field: 'arguments.limit', value: 10 }],
      },
      redactions: [
        {
          field: 'arguments',
          strategy: 'replace',
          pattern: 'x',
          replacement: 'y',
        },
      ],
    };
    answer(transform);
    await expect(decisions.decide('tool_call', CONTEXT)).resolves.toEqual(
      transform,
    );
    answer({ decision: 'deny', reason: 'Never.', halt: true });
    await expect(decisions.decide('tool_call', CONTEXT)).resolves.toEqual({
      decision: 'deny',
      reason: 'Never.',
      halt: true,
    });
  });

  it.each([
    ['a redact without redactions', { decision: 'redact', redactions: [] }],
    [
      'a replace without a pattern',
      {
        decision: 'redact',
        redactions: [{ field: 'messages', strategy: 'replace' }],
      },
    ],
    [
      'an unknown operation',
      {
        decision: 'transform',
        transformation: { operations: [{ op: 'drop', field: 'x' }] },
      },
    ],
  ])('fails the evaluation on %s', async (_, result) => {
    answer(result);
    await expect(decisions.decide('input', CONTEXT)).rejects.toBeInstanceOf(
      PolicyEvaluationError,
    );
  });

  it.each([
    ['no decision (the policy is not loaded)', undefined, 200, /no decision/],
    ['not a decision', { decision: 'maybe' }, 200, /isn't an APS decision/],
    ['an error', { code: 'internal_error' }, 500, /HTTP 500/],
  ])('fails the evaluation on %s', async (_, result, status, cause) => {
    answer(result, status);
    const error = await decisions
      .decide('input', CONTEXT)
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(PolicyEvaluationError);
    expect((error as PolicyEvaluationError).policy_id).toBe(
      'opa:aether.aps.input',
    );
    expect(String((error as Error).cause)).toMatch(cause);
  });

  it('fails the evaluation when OPA is unreachable', async () => {
    const unreachable = new OpaDecisions({
      url: 'http://127.0.0.1:1',
      timeoutMs: 2000,
    });
    await expect(unreachable.decide('input', CONTEXT)).rejects.toBeInstanceOf(
      PolicyEvaluationError,
    );
  });
});

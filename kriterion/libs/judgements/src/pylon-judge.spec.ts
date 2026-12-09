import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceUnavailableException } from '@nestjs/common';

import { ProblemException } from '@kriterion/core';

import {
  JudgeModelRefusedError,
  JudgeOutputInvalidError,
} from './judge-failures.js';
import type { JudgeCall } from './judge.js';
import { PylonJudge } from './pylon-judge.js';

interface Recorded {
  path: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

type Reply = { status: number; body: unknown };

/** Pylon at a local port: records each request, answers from `replies`. */
class FakePylon {
  readonly requests: Recorded[] = [];
  replies: Reply[] = [];
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        this.requests.push({
          path: request.url ?? '',
          headers: request.headers,
          body: JSON.parse(body || '{}') as Record<string, unknown>,
        });
        const reply = this.replies.shift() ?? { status: 500, body: {} };
        response.writeHead(reply.status, {
          'content-type':
            reply.status >= 400
              ? 'application/problem+json'
              : 'application/json',
        });
        response.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) =>
      this.server.listen(0, '127.0.0.1', resolve),
    );
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}

/** An OpenAI-compatible chat completion whose content is `text`. */
const completion = (text: string): Reply => ({
  status: 200,
  body: {
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: 1,
    model: 'llama',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: text },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
  },
});

const call = (provider = 'ollama'): JudgeCall => ({
  token: 'task-token',
  executionId: '0190d2c4-0000-7000-8000-000000000001',
  model: { provider, model: 'llama' },
  rubric: 'Score the explanation.',
  criterion: { key: 'explains', description: 'Explains the root cause.' },
  subjects: [{ kind: 'text', title: 'Summary', content: 'It was a race.' }],
});

describe('PylonJudge', () => {
  const pylon = new FakePylon();
  let judge: PylonJudge;

  beforeAll(async () => {
    judge = new PylonJudge({ url: await pylon.start(), timeoutMs: 5000 });
  });

  afterAll(() => pylon.stop());

  beforeEach(() => {
    pylon.requests.length = 0;
    pylon.replies = [];
  });

  it("calls Pylon's pass-through with the task token, as a judge", async () => {
    pylon.replies = [
      completion('{"score": 0.75, "reasoning": "Mostly explained."}'),
    ];
    await expect(judge.judge(call())).resolves.toEqual({
      score: 0.75,
      reasoning: 'Mostly explained.',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    const [request] = pylon.requests;
    expect(request.path).toBe('/v1/providers/ollama/v1/chat/completions');
    expect(request.headers).toMatchObject({
      authorization: 'Bearer task-token',
      'x-aether-purpose': 'judge',
      'x-aether-execution-id': '0190d2c4-0000-7000-8000-000000000001',
    });
    expect(request.body).toMatchObject({ model: 'llama', temperature: 0 });
    expect(JSON.stringify(request.body.messages)).toContain(
      'Score the explanation.',
    );
  });

  it("goes to each provider's own API", async () => {
    for (const [provider, path] of [
      ['anthropic', '/v1/providers/anthropic/v1/messages'],
      ['openai', '/v1/providers/openai/v1/responses'],
      ['mistral', '/v1/providers/mistral/v1/chat/completions'],
      ['google', '/v1/providers/google/v1beta/models/llama:generateContent'],
    ] as const) {
      pylon.requests.length = 0;
      pylon.replies = [{ status: 503, body: { code: 'UNAVAILABLE' } }];
      await expect(judge.judge(call(provider))).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(pylon.requests[0].path).toBe(path);
      expect(pylon.requests[0].headers['x-aether-purpose']).toBe('judge');
    }
  });

  it('asks once more for an answer that is not a score, then gives up', async () => {
    pylon.replies = [
      completion('I think it is fine.'),
      completion('{"score": 1, "reasoning": "Explained."}'),
    ];
    await expect(judge.judge(call())).resolves.toMatchObject({ score: 1 });

    pylon.replies = [
      completion('fine'),
      completion('{"score": 7, "reasoning": "x"}'),
    ];
    await expect(judge.judge(call())).rejects.toBeInstanceOf(
      JudgeOutputInvalidError,
    );
  });

  it("passes on Pylon's budget and policy refusals", async () => {
    const budget = { scope: 'task_tree', scopeId: 'tree' };
    pylon.replies = [
      {
        status: 402,
        body: { code: 'BUDGET_EXHAUSTED', detail: 'No room.', budget },
      },
    ];
    const exhausted = await judge
      .judge(call())
      .catch((error: unknown) => error);
    expect(exhausted).toBeInstanceOf(ProblemException);
    expect(exhausted).toMatchObject({
      status: 402,
      code: 'BUDGET_EXHAUSTED',
      extensions: { budget },
    });

    pylon.replies = [
      {
        status: 403,
        body: { code: 'MODEL_NOT_ALLOWED', detail: 'No.', policyId: 'p' },
      },
    ];
    await expect(judge.judge(call())).rejects.toMatchObject({
      status: 403,
      code: 'MODEL_NOT_ALLOWED',
      extensions: { policyId: 'p' },
    });
  });

  it('calls any other refusal a refused model, and 429 unavailable', async () => {
    pylon.replies = [{ status: 404, body: { code: 'NOT_FOUND' } }];
    await expect(judge.judge(call())).rejects.toBeInstanceOf(
      JudgeModelRefusedError,
    );
    pylon.replies = [{ status: 429, body: {} }];
    await expect(judge.judge(call())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("is unavailable when Pylon doesn't answer", async () => {
    const nowhere = new PylonJudge({
      url: 'http://127.0.0.1:1',
      timeoutMs: 2000,
    });
    await expect(nowhere.judge(call())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

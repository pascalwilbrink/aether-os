import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ServiceTokens } from '@kriterion/core';

import { UsageUnavailableError } from './evaluation.errors.js';
import { PylonEvaluationUsage } from './pylon-evaluation-usage.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const TASKS = Array.from(
  { length: 101 },
  (_, index) =>
    `0193a1b2-c3d4-7e5f-8a9b-${index.toString(16).padStart(12, '0')}`,
);

/** Pylon's usage at a local port: answers `status`, records each request. */
class FakePylon {
  readonly requests: { url: URL; authorization?: string }[] = [];
  statuses: number[] = [];
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      this.requests.push({ url, authorization: request.headers.authorization });
      const status = this.statuses.shift() ?? 200;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify(
          status === 200
            ? {
                items: [
                  ...url.searchParams.getAll('taskTreeId'),
                  ...url.searchParams.getAll('taskId'),
                ].map((id, n) => ({
                  group: id,
                  modelCalls: n + 1,
                  inputTokens: 10,
                  outputTokens: 1,
                  cacheReadTokens: 0,
                  cacheWriteTokens: 0,
                  costUsd: n === 0 ? null : '0.01',
                })),
              }
            : { title: 'Nope', status },
        ),
      );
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

describe('PylonEvaluationUsage', () => {
  const pylon = new FakePylon();
  let baseUrl: string;
  let invalidated = 0;
  const tokens = {
    token: () => Promise.resolve('kriterion-token'),
    invalidate: () => {
      invalidated += 1;
    },
  } as unknown as ServiceTokens;

  beforeAll(async () => {
    baseUrl = await pylon.start();
  });
  afterAll(() => pylon.stop());
  beforeEach(() => {
    pylon.requests.length = 0;
    pylon.statuses = [];
    invalidated = 0;
  });

  it("asks for tasks' own calls by task", async () => {
    const usage = await new PylonEvaluationUsage({ baseUrl }, tokens).ownByTask(
      ORG,
      TASKS.slice(0, 2),
    );
    expect(pylon.requests).toHaveLength(1);
    const { searchParams } = pylon.requests[0].url;
    expect(searchParams.getAll('taskId')).toEqual(TASKS.slice(0, 2));
    expect(searchParams.getAll('taskTreeId')).toEqual([]);
    expect(searchParams.get('groupBy')).toBe('task');
    expect(usage.get(TASKS[1])?.costUsd).toBe('0.01');
  });

  it('asks by task tree, 100 at a time, with its own token', async () => {
    const usage = await new PylonEvaluationUsage({ baseUrl }, tokens).byTask(
      ORG,
      TASKS,
    );
    expect(pylon.requests.map(({ url }) => url.pathname)).toEqual([
      `/v1/organizations/${ORG}/usage`,
      `/v1/organizations/${ORG}/usage`,
    ]);
    expect(pylon.requests[0].url.searchParams.getAll('taskTreeId')).toEqual(
      TASKS.slice(0, 100),
    );
    expect(pylon.requests[1].url.searchParams.getAll('taskTreeId')).toEqual([
      TASKS[100],
    ]);
    expect(pylon.requests[0].url.searchParams.get('groupBy')).toBe('task_tree');
    expect(pylon.requests[0].authorization).toBe('Bearer kriterion-token');
    expect(usage.size).toBe(101);
    expect(usage.get(TASKS[0])).toEqual({
      modelCalls: 1,
      inputTokens: 10,
      outputTokens: 1,
      costUsd: null,
    });
    expect(usage.get(TASKS[1])?.costUsd).toBe('0.01');
  });

  it('renews a refused token once, and is unavailable otherwise', async () => {
    const client = new PylonEvaluationUsage({ baseUrl }, tokens);
    pylon.statuses = [401];
    await expect(client.byTask(ORG, TASKS.slice(0, 1))).resolves.toHaveProperty(
      'size',
      1,
    );
    expect(invalidated).toBe(1);

    pylon.statuses = [503];
    await expect(client.byTask(ORG, TASKS.slice(0, 1))).rejects.toBeInstanceOf(
      UsageUnavailableError,
    );
    pylon.statuses = [401, 401];
    await expect(client.byTask(ORG, TASKS.slice(0, 1))).rejects.toBeInstanceOf(
      UsageUnavailableError,
    );
    await expect(
      new PylonEvaluationUsage(
        { baseUrl: 'http://127.0.0.1:1', timeoutMs: 1000 },
        tokens,
      ).byTask(ORG, TASKS.slice(0, 1)),
    ).rejects.toBeInstanceOf(UsageUnavailableError);
  });
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ServiceTokens } from '@kriterion/core';

import { HttpTaskBriefs, TaskBriefsUnavailableError } from './task-briefs.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const TASK = '0193a1b2-c3d4-7e5f-8a9b-000000000002';

const BRIEF = {
  taskId: TASK,
  organizationId: ORG,
  projectId: ORG,
  parentTaskId: null,
  status: 'succeeded',
  agentId: ORG,
  taskTemplateId: null,
  title: 'Fix it',
  description: 'Fix the bug.',
  expectedOutcome: null,
  requirements: [],
  constraints: [],
  deliverables: [],
  acceptanceCriteria: [],
  replay: { repository: null, inputFiles: [] },
  needs: [],
};

describe('HttpTaskBriefs', () => {
  const requests: { path?: string; authorization?: string }[] = [];
  let statuses: number[] = [];
  let server: Server;
  let briefs: HttpTaskBriefs;
  let invalidated = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      requests.push({
        path: request.url,
        authorization: request.headers.authorization,
      });
      const status = statuses.shift() ?? 200;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify(status === 200 ? BRIEF : { title: 'No', status }),
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const tokens = {
      token: () => Promise.resolve('kriterion-token'),
      invalidate: () => {
        invalidated += 1;
      },
    } as unknown as ServiceTokens;
    briefs = new HttpTaskBriefs(
      {
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      },
      tokens,
    );
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    requests.length = 0;
    statuses = [];
    invalidated = 0;
  });

  it("reads a task's brief with Kriterion's own token", async () => {
    await expect(briefs.brief(ORG, TASK)).resolves.toEqual(BRIEF);
    expect(requests).toEqual([
      {
        path: `/v1/organizations/${ORG}/tasks/${TASK}/brief`,
        authorization: 'Bearer kriterion-token',
      },
    ]);
  });

  it('renews a refused token once, and answers no task for a 404', async () => {
    statuses = [401, 404];
    await expect(briefs.brief(ORG, TASK)).resolves.toBeNull();
    expect(invalidated).toBe(1);
  });

  it('is unavailable for anything else', async () => {
    statuses = [500];
    await expect(briefs.brief(ORG, TASK)).rejects.toBeInstanceOf(
      TaskBriefsUnavailableError,
    );
  });
});

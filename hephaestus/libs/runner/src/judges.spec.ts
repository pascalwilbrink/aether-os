import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ApiTypes } from '@hephaestus/core';
import { BudgetExceededError } from '@hephaestus/models';

import {
  KriterionJudges,
  MAX_SUBJECT_CHARS,
  subjectsOf,
  type JudgeRequest,
} from './judges.js';
import { RunnerFailure } from './runner.errors.js';

const ORG = '0195f2a0-0000-7000-8000-000000000001';
const PROJECT = '0195f2a0-0000-7000-8000-000000000002';
const EXECUTION = '0195f2a0-0000-7000-8000-000000000003';
const VERSION = '0195f2a0-0000-7000-8000-0000000000e2';

const request = (overrides: Partial<JudgeRequest> = {}): JudgeRequest => ({
  token: 'task-token',
  organizationId: ORG,
  projectId: PROJECT,
  executionId: EXECUTION,
  round: 2,
  criterion: { key: 'clear', description: 'It is clear' },
  check: {
    type: 'judge',
    evaluatorId: '0195f2a0-0000-7000-8000-0000000000e1',
    evaluatorVersionId: VERSION,
    threshold: 0.8,
  },
  subjects: [{ artifactId: 'a', kind: 'text', title: 'Notes', content: 'Hi' }],
  ...overrides,
});

describe('KriterionJudges', () => {
  let server: Server;
  let url: string;
  const received: {
    path: string;
    headers: Record<string, unknown>;
    body: unknown;
  }[] = [];
  let answer: [number, unknown] = [201, {}];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        received.push({
          path: req.url ?? '',
          headers: req.headers,
          body: JSON.parse(body) as unknown,
        });
        res.writeHead(answer[0], { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer[1]));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    received.length = 0;
  });

  it("asks for a judgement with the task's token and an idempotency key", async () => {
    answer = [
      201,
      { score: 0.85, threshold: 0.8, passed: true, reasoning: 'Clear.' },
    ];
    await expect(new KriterionJudges(url).judge(request())).resolves.toEqual({
      score: 0.85,
      threshold: 0.8,
      passed: true,
      reasoning: 'Clear.',
    });
    expect(received).toEqual([
      {
        path: `/v1/organizations/${ORG}/projects/${PROJECT}/judgements`,
        headers: expect.objectContaining({
          authorization: 'Bearer task-token',
          'idempotency-key': `${EXECUTION}:2:clear`,
        }),
        body: {
          evaluatorVersionId: VERSION,
          executionId: EXECUTION,
          round: 2,
          criterion: { key: 'clear', description: 'It is clear' },
          threshold: 0.8,
          subjects: [
            { artifactId: 'a', kind: 'text', title: 'Notes', content: 'Hi' },
          ],
        },
      },
    ]);
  });

  it("maps Kriterion's refusals to the runner's failures", async () => {
    const judges = new KriterionJudges(url);
    const failure = async (status: number, body: unknown) => {
      answer = [status, body];
      return judges.judge(request()).then(
        () => null,
        (error: unknown) => error,
      );
    };
    const budget = await failure(402, {
      code: 'BUDGET_EXHAUSTED',
      detail: 'No room',
      budget: { scope: 'project', scopeId: PROJECT },
    });
    expect(budget).toBeInstanceOf(BudgetExceededError);
    expect(budget).toMatchObject({ scope: 'project', scopeId: PROJECT });
    expect(
      await failure(403, { code: 'MODEL_NOT_ALLOWED', detail: 'denied' }),
    ).toMatchObject({ reason: 'policy_denied' });
    for (const status of [409, 404, 400]) {
      expect(await failure(status, { code: 'X', detail: 'no' })).toMatchObject({
        reason: 'infrastructure',
        retryable: false,
      });
    }
    for (const status of [502, 503, 429]) {
      const error = await failure(status, { detail: 'later' });
      expect(error).toBeInstanceOf(RunnerFailure);
      expect(error).toMatchObject({
        reason: 'infrastructure',
        retryable: true,
      });
    }
    const down = await new KriterionJudges('http://127.0.0.1:1')
      .judge(request())
      .catch((error: unknown) => error);
    expect(down).toMatchObject({ reason: 'infrastructure', retryable: true });
  });
});

describe('subjectsOf', () => {
  const artifact = (overrides: Record<string, unknown>) =>
    ({
      id: `id-${String(overrides['title'])}`,
      status: 'pending',
      ...overrides,
    }) as unknown as ApiTypes.ArtifactResponse;

  it('gives the judge what it can read of each artifact, oldest first', () => {
    expect(
      subjectsOf([
        artifact({ kind: 'text', title: 'Notes', content: 'Hello' }),
        artifact({ kind: 'json', title: 'Data', content: { a: 1 } }),
        artifact({ kind: 'verification', title: 'Round 1' }),
        artifact({
          kind: 'text',
          title: 'Old',
          content: 'x',
          status: 'partial',
        }),
        artifact({
          kind: 'file',
          title: 'Chart',
          fileName: 'chart.png',
          contentType: 'image/png',
          sizeBytes: 10,
        }),
        artifact({
          kind: 'pull_request',
          title: 'Fix',
          branch: 'aether/1',
          baseBranch: 'main',
          repository: 'acme/app',
          description: 'Fixes it.',
        }),
      ]).map(({ title, content }) => [title, content]),
    ).toEqual([
      ['Notes', 'Hello'],
      ['Data', '{\n  "a": 1\n}'],
      [
        'Chart',
        "A file: chart.png (image/png, 10 bytes). Its content isn't shown.",
      ],
      ['Fix', 'Pull request from aether/1 into main of acme/app.\n\nFixes it.'],
    ]);
  });

  it("cuts long content and keeps the newest within Kriterion's limits", () => {
    const long = 'x'.repeat(MAX_SUBJECT_CHARS * 2);
    const subjects = subjectsOf(
      Array.from({ length: 30 }, (_, i) =>
        artifact({ kind: 'text', title: `${i}`, content: long }),
      ),
    );
    expect(subjects.every((s) => s.content.length <= MAX_SUBJECT_CHARS)).toBe(
      true,
    );
    expect(subjects[0].content.endsWith('[… cut here]')).toBe(true);
    // 512 KiB together: the newest seven (each a little over 64 KiB in bytes).
    expect(subjects.map((s) => s.title)).toEqual([
      '23',
      '24',
      '25',
      '26',
      '27',
      '28',
      '29',
    ]);
    expect(
      subjectsOf(
        Array.from({ length: 30 }, (_, i) =>
          artifact({ kind: 'text', title: `${i}`, content: 'short' }),
        ),
      ),
    ).toHaveLength(20);
  });
});

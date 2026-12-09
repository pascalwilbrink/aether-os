import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceUnavailableException } from '@nestjs/common';

import { ServiceTokens, type ApiTypes } from '@hephaestus/core';

import { KriterionEvaluatorPins, NoEvaluatorPins } from './evaluator-pins.js';
import { InvalidTaskCriteriaError } from './task.errors.js';

const ORG = '0195f2a0-0000-7000-8000-000000000001';
const EVALUATOR = '0195f2a0-0000-7000-8000-0000000000e1';
const PUBLISHED = '0195f2a0-0000-7000-8000-0000000000e2';
const DRAFT = '0195f2a0-0000-7000-8000-0000000000e3';

class CountingTokens extends ServiceTokens {
  issued = 0;
  invalidated = 0;
  token(): Promise<string> {
    this.issued += 1;
    return Promise.resolve(`token-${this.issued}`);
  }
  override invalidate(): void {
    this.invalidated += 1;
  }
}

const evaluator = (overrides: Record<string, unknown> = {}) => ({
  id: EVALUATOR,
  organizationId: ORG,
  name: 'Clarity',
  description: '',
  status: 'active',
  publishedVersionId: PUBLISHED,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const version = (id: string, status: string) => ({
  id,
  evaluatorId: EVALUATOR,
  organizationId: ORG,
  version: 1,
  status,
  rubric: 'Score clarity.',
  model: { provider: 'anthropic', model: 'claude' },
  passThreshold: 0.7,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  publishedAt: null,
});

const judge = (
  check: Partial<Extract<ApiTypes.CriterionCheck, { type: 'judge' }>> = {},
  key = 'clear',
): ApiTypes.AcceptanceCriterionRequest => ({
  key,
  description: 'It is clear',
  check: { type: 'judge', evaluatorId: EVALUATOR, ...check },
});

describe('KriterionEvaluatorPins', () => {
  let server: Server;
  let url: string;
  const requests: { path: string; auth: string | undefined }[] = [];
  /** Answers by path: [status, body], in turn. */
  const answers = new Map<string, [number, unknown][]>();

  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = req.url ?? '';
      requests.push({ path, auth: req.headers.authorization });
      const queue = answers.get(path);
      const [status, body] = (queue && queue.length > 1
        ? queue.shift()
        : queue?.[0]) ?? [404, {}];
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    requests.length = 0;
    answers.clear();
  });

  const evaluatorPath = `/v1/organizations/${ORG}/evaluators/${EVALUATOR}`;
  const versionPath = (id: string) => `${evaluatorPath}/versions/${id}`;

  it("pins the evaluator's published version, asking once per evaluator", async () => {
    answers.set(evaluatorPath, [[200, evaluator()]]);
    const pins = new KriterionEvaluatorPins(url, new CountingTokens());
    const other: ApiTypes.AcceptanceCriterionRequest = {
      key: 'tests',
      description: 'Tests pass',
      check: { type: 'command', command: 'pnpm test' },
    };
    await expect(
      pins.pin(ORG, [judge(), other, judge({ threshold: 0.9 }, 'clearer')]),
    ).resolves.toEqual([
      judge({ evaluatorVersionId: PUBLISHED }),
      other,
      judge({ evaluatorVersionId: PUBLISHED, threshold: 0.9 }, 'clearer'),
    ]);
    expect(requests).toEqual([{ path: evaluatorPath, auth: 'Bearer token-1' }]);
  });

  it('pins the version a check names when it can judge', async () => {
    answers.set(evaluatorPath, [[200, evaluator()]]);
    answers.set(versionPath(PUBLISHED), [
      [200, version(PUBLISHED, 'deprecated')],
    ]);
    answers.set(versionPath(DRAFT), [[200, version(DRAFT, 'draft')]]);
    const pins = new KriterionEvaluatorPins(url, new CountingTokens());
    await expect(
      pins.pin(ORG, [judge({ evaluatorVersionId: PUBLISHED })]),
    ).resolves.toEqual([judge({ evaluatorVersionId: PUBLISHED })]);
    await expect(
      pins.pin(ORG, [judge({ evaluatorVersionId: DRAFT })]),
    ).rejects.toThrow(/is a draft/);
  });

  it('refuses evaluators that are missing, archived or unpublished', async () => {
    const pins = new KriterionEvaluatorPins(url, new CountingTokens());
    await expect(pins.pin(ORG, [judge()])).rejects.toBeInstanceOf(
      InvalidTaskCriteriaError,
    );
    answers.set(evaluatorPath, [[200, evaluator({ status: 'archived' })]]);
    await expect(pins.pin(ORG, [judge()])).rejects.toThrow(/archived/);
    answers.set(evaluatorPath, [
      [200, evaluator({ publishedVersionId: null })],
    ]);
    await expect(pins.pin(ORG, [judge()])).rejects.toThrow(
      /no published version/,
    );
  });

  it('renews a stale token once, and is unavailable when Kriterion is', async () => {
    const tokens = new CountingTokens();
    answers.set(evaluatorPath, [
      [401, {}],
      [200, evaluator()],
    ]);
    const pins = new KriterionEvaluatorPins(url, tokens);
    await expect(pins.pin(ORG, [judge()])).resolves.toHaveLength(1);
    expect(tokens.invalidated).toBe(1);

    answers.set(evaluatorPath, [[500, {}]]);
    await expect(pins.pin(ORG, [judge()])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    const down = new KriterionEvaluatorPins(
      'http://127.0.0.1:1',
      new CountingTokens(),
    );
    await expect(down.pin(ORG, [judge()])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe('NoEvaluatorPins', () => {
  it('pins nothing to judge with, and refuses judge checks', async () => {
    const pins = new NoEvaluatorPins();
    await expect(pins.pin(ORG, [])).resolves.toEqual([]);
    await expect(pins.pin(ORG, [judge()])).rejects.toBeInstanceOf(
      InvalidTaskCriteriaError,
    );
  });
});

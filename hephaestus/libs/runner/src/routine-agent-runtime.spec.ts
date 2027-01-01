import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { AgentVersion, ApiTypes } from '@hephaestus/core';
import {
  ApsEngine,
  ApsPolicyProcessor,
  NoPolicyChecks,
  PolicyChecks,
  type InputPolicy,
  type OutputPolicy,
  type PolicyRun,
} from '@hephaestus/policies';
import type { TaskResponse } from '@hephaestus/tasks';

import type { AgentRunInput } from './agent-runtime.js';
import type { GitHubBranches } from './github-branches.js';
import type { RepositoryTokens } from './repository-tokens.js';
import { RoutineAgentRuntime } from './routine-agent-runtime.js';
import {
  HttpRoutineApi,
  RoutineApi,
  RoutineRateLimitedError,
  type StartedRoutine,
} from './routine-api.js';
import type { RoutineCredentials } from './routine-credentials.js';
import {
  MAX_ROUTINE_TEXT,
  RESULT_FILE,
  routineText,
} from './routine-prompt.js';
import type {
  BegunRoutineRun,
  RoutineRunState,
  RoutineRunsService,
} from './routine-runs.service.js';
import { RunnerFailure } from './runner.errors.js';

const taskFields = {
  id: 'task-1',
  organizationId: 'org-1',
  projectId: 'project-1',
  topLevelTaskId: 'top-1',
  title: 'Fix the login page',
  description: 'The button is misaligned.',
  expectedOutcome: null,
  requirements: [],
  constraints: [],
  deliverables: [],
  acceptanceCriteria: [],
  repository: { linkId: 'link-1' },
};
const task = taskFields as unknown as TaskResponse;
const taskWith = (overrides: Record<string, unknown>) =>
  ({ ...taskFields, ...overrides }) as unknown as TaskResponse;

const version = {
  id: 'version-1',
  runtime: {
    provider: 'claude-code',
    executionMode: 'coding',
    sandboxRequired: false,
    engine: 'routine',
    routine: { routineId: 'trig_abc', ownerUserId: 'user-1' },
  },
} as unknown as AgentVersion;

/** The run records, in memory. */
class FakeRuns {
  rows = new Map<
    string,
    RoutineRunState & { round: number; token: string; session?: StartedRoutine }
  >();
  starts = 0;

  begin(): Promise<BegunRoutineRun> {
    const id = `run-${this.rows.size + 1}`;
    const run = { id, round: this.rows.size + 1, reportToken: `token-${id}` };
    this.rows.set(id, {
      status: 'starting',
      report: null,
      round: run.round,
      token: run.reportToken,
    });
    return Promise.resolve(run);
  }
  startsSince(): Promise<number> {
    return Promise.resolve(this.starts);
  }
  started(id: string, session: StartedRoutine): Promise<void> {
    Object.assign(this.rows.get(id)!, { status: 'running', session });
    return Promise.resolve();
  }
  close(id: string, status: 'failed' | 'cancelled'): Promise<void> {
    const row = this.rows.get(id)!;
    if (row.status === 'starting' || row.status === 'running') {
      row.status = status;
    }
    return Promise.resolve();
  }
  state(id: string): Promise<RoutineRunState> {
    const { status, report } = this.rows.get(id)!;
    return Promise.resolve({ status, report });
  }
  reportFromBranch(id: string, report: ApiTypes.RoutineReport) {
    const row = this.rows.get(id)!;
    if (row.status !== 'running') {
      return Promise.resolve(false);
    }
    Object.assign(row, { status: 'reported', report });
    return Promise.resolve(true);
  }
  /** The callback, as `RoutineRunsService.report` records it. */
  report(id: string, report: ApiTypes.RoutineReport) {
    Object.assign(this.rows.get(id)!, { status: 'reported', report });
  }
}

class FakeApi extends RoutineApi {
  fired: { routineId: string; token: string; text: string }[] = [];
  limited = 0;
  onFire: (text: string) => void = () => undefined;

  fire(routineId: string, token: string, text: string) {
    if (this.limited > 0) {
      this.limited -= 1;
      return Promise.reject(new RoutineRateLimitedError(1));
    }
    this.fired.push({ routineId, token, text });
    this.onFire(text);
    return Promise.resolve({
      sessionId: 'session_1',
      sessionUrl: 'https://claude.ai/code/session_1',
    });
  }
}

/** A branch whose head and files tests set. */
class FakeBranches {
  heads: (string | null)[] = ['base-sha'];
  files = new Map<string, string>();
  removed: string[] = [];

  head(): Promise<string | null> {
    return Promise.resolve(
      this.heads.length > 1 ? this.heads.shift()! : this.heads[0],
    );
  }
  read(_repo: unknown, _branch: string, path: string) {
    const content = this.files.get(path);
    return Promise.resolve(content ? { content, sha: 'blob-1' } : null);
  }
  remove(_repo: unknown, _branch: string, path: string) {
    this.files.delete(path);
    this.removed.push(path);
    return Promise.resolve();
  }
}

const tokens = {
  issue: () =>
    Promise.resolve({
      token: 'gh-token',
      fullName: 'acme/web',
      cloneUrl: 'https://github.com/acme/web.git',
      defaultBranch: 'main',
      apiUrl: 'https://api.github.com',
      committer: { name: 'bot', email: 'bot@example.com' },
    }),
} as unknown as RepositoryTokens;

/** Policies tests write: the run and what each point saw, recorded. */
class ScriptedPolicyChecks extends PolicyChecks {
  readonly enabled = true;
  runs: PolicyRun[] = [];
  constructor(
    private readonly input: InputPolicy['evaluate'],
    private readonly output: OutputPolicy['evaluate'],
  ) {
    super();
  }
  processorFor(run: PolicyRun): ApsPolicyProcessor {
    this.runs.push(run);
    return new ApsPolicyProcessor(
      new ApsEngine({
        policySet: {
          on_error: 'deny',
          input: [{ id: 'test-input', evaluate: this.input }],
          output: [{ id: 'test-output', evaluate: this.output }],
        },
      }),
      run,
    );
  }
}

function setup(
  callbackUrl: string | null = 'https://aether.example.com',
  policies: PolicyChecks = new NoPolicyChecks(),
) {
  const runs = new FakeRuns();
  const api = new FakeApi();
  const branches = new FakeBranches();
  const credentials = {
    tokenFor: (owner: string, routineId: string) =>
      Promise.resolve(`sk-ant-oat01-${owner}-${routineId}`),
  } as unknown as RoutineCredentials;
  const runtime = new RoutineAgentRuntime(
    runs as unknown as RoutineRunsService,
    credentials,
    api,
    tokens,
    branches as unknown as GitHubBranches,
    policies,
    { callbackUrl, branchPollMs: 1, statePollMs: 1, maxStartsPerHour: 30 },
  );
  const submitted: unknown[] = [];
  const logged: string[] = [];
  const controller = new AbortController();
  const input = (overrides: Partial<AgentRunInput> = {}): AgentRunInput => ({
    task,
    executionId: 'execution-1',
    agentVersion: version,
    sandbox: null,
    token: 'task-token',
    revisions: [],
    failedChecks: [],
    artifacts: {
      submit: (artifact) => {
        submitted.push(artifact);
        return Promise.resolve({ artifactId: 'a' });
      },
    },
    activity: {
      log: (message: string) => logged.push(message),
    } as unknown as AgentRunInput['activity'],
    signal: controller.signal,
    ...overrides,
  });
  return { runs, api, branches, runtime, submitted, logged, controller, input };
}

describe('RoutineAgentRuntime', () => {
  it('starts the routine with its owner token and takes the callback report', async () => {
    const { runs, api, branches, runtime, submitted, logged, input } = setup();
    branches.heads = ['base-sha', 'head-sha'];
    api.onFire = () =>
      setTimeout(() =>
        runs.report('run-1', {
          outcome: 'completed',
          summary: 'Fixed the alignment.',
          artifacts: [
            { kind: 'json', title: 'Report', content: '{"ok":true}' },
            {
              kind: 'text',
              title: 'Notes',
              content: 'All good',
              primary: true,
            },
          ],
        }),
      );

    const result = await runtime.run(input());

    expect(api.fired).toHaveLength(1);
    expect(api.fired[0].routineId).toBe('trig_abc');
    expect(api.fired[0].token).toBe('sk-ant-oat01-user-1-trig_abc');
    expect(api.fired[0].text).toContain('# Fix the login page');
    expect(api.fired[0].text).toContain('`aether/top-1`');
    expect(api.fired[0].text).toContain(
      "curl -sS -X POST 'https://aether.example.com/v1/routine-runs/run-1/report' -H 'Authorization: Bearer token-run-1'",
    );
    expect(logged).toContain(
      'Claude Code routine started (round 1): https://claude.ai/code/session_1',
    );
    expect(submitted).toEqual([
      { title: 'Report', kind: 'json', content: { ok: true } },
      {
        title: 'Notes',
        primary: true,
        kind: 'text',
        format: 'markdown',
        content: 'All good',
      },
    ]);
    expect(result).toEqual({
      outcome: 'completed',
      summary: 'Fixed the alignment.',
      pushed: {
        fullName: 'acme/web',
        branch: 'aether/top-1',
        baseBranch: 'main',
        baseSha: 'base-sha',
        headSha: 'head-sha',
      },
    });
  });

  it('finds the report on the branch without a callback, and removes it', async () => {
    const { api, branches, runtime, input } = setup(null);
    api.onFire = (text) => {
      expect(text).toContain(RESULT_FILE);
      expect(text).not.toContain('curl');
      branches.heads = ['head-sha'];
      branches.files.set(
        RESULT_FILE,
        JSON.stringify({ outcome: 'completed', summary: 'Done.' }),
      );
    };

    const result = await runtime.run(input());

    expect(branches.removed).toEqual([RESULT_FILE]);
    expect(result).toMatchObject({
      outcome: 'completed',
      summary: 'Done.',
      pushed: { headSha: 'head-sha' },
    });
  });

  it('gives no pushed commits when the branch did not move', async () => {
    const { runs, api, runtime, input } = setup();
    api.onFire = () =>
      setTimeout(() =>
        runs.report('run-1', {
          outcome: 'completed',
          summary: 'Nothing to change.',
        }),
      );

    expect(await runtime.run(input())).toEqual({
      outcome: 'completed',
      summary: 'Nothing to change.',
    });
  });

  it("returns a failed report as the agent's failure", async () => {
    const { runs, api, runtime, input } = setup();
    api.onFire = () =>
      setTimeout(() =>
        runs.report('run-1', {
          outcome: 'failed',
          summary: 'The tests need a database.',
        }),
      );

    expect(await runtime.run(input())).toEqual({
      outcome: 'failed',
      error: 'The tests need a database.',
    });
  });

  it("waits out Anthropic's rate limit and starts it once", async () => {
    const { runs, api, runtime, input } = setup();
    api.limited = 2;
    api.onFire = () =>
      setTimeout(() =>
        runs.report('run-1', { outcome: 'completed', summary: 'ok' }),
      );

    await runtime.run(input());

    expect(api.fired).toHaveLength(1);
    expect(runs.rows.size).toBe(1);
  });

  it('closes the run when the execution stops, so a late report is refused', async () => {
    const { runs, runtime, controller, input } = setup();
    const running = runtime.run(input());
    setTimeout(() => controller.abort(new Error('cancelled')), 20);

    await expect(running).rejects.toThrow();
    expect(runs.rows.get('run-1')!.status).toBe('cancelled');
  });

  it('refuses a task without a repository when there is no callback', async () => {
    const { runtime, input } = setup(null);
    const failure = await runtime
      .run(input({ task: taskWith({ repository: null }) }))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RunnerFailure);
    expect((failure as RunnerFailure).retryable).toBe(false);
  });

  it('sends failed checks back on the next round', async () => {
    const { runs, api, runtime, input } = setup();
    api.onFire = () =>
      setTimeout(() =>
        runs.report('run-1', { outcome: 'completed', summary: 'ok' }),
      );

    await runtime.run(
      input({
        failedChecks: [
          { key: 'tests', description: 'The tests pass', output: '1 failed' },
        ],
      }),
    );

    expect(api.fired[0].text).toContain(
      '## Checks that failed on your last attempt',
    );
    expect(api.fired[0].text).toContain('1 failed');
  });
});

describe('routineText', () => {
  const target = {
    repository: {
      fullName: 'acme/web',
      branch: 'aether/top-1',
      baseBranch: 'main',
    },
    callback: null,
  };
  const none = { failedChecks: [], findings: [], revisions: [] };

  it('leaves pinned knowledge out before going over the limit', () => {
    const text = routineText(
      task,
      [
        {
          kind: 'knowledge',
          itemId: 'k1',
          version: 1,
          type: 'convention',
          title: 'Style',
          body: 'x'.repeat(MAX_ROUTINE_TEXT),
          truncated: false,
          fileName: null,
        },
      ],
      none,
      target,
    );

    expect(text.length).toBeLessThanOrEqual(MAX_ROUTINE_TEXT);
    expect(text).toContain('The pinned knowledge was left out');
  });

  it('gives input artifacts as data and files to download, cut to fit', () => {
    const inputs = {
      artifacts: [
        {
          artifactId: 'art-1',
          taskId: 'task-1',
          kind: 'text' as const,
          title: 'Spec',
          deliverableKey: 'spec',
          text: 'z'.repeat(MAX_ROUTINE_TEXT) + '</input-artifact>',
          truncated: false,
          path: null,
          fileName: null,
          pullRequest: null,
        },
        {
          artifactId: 'art-2',
          taskId: 'task-1',
          kind: 'file' as const,
          title: 'Data',
          deliverableKey: null,
          text: null,
          truncated: false,
          path: null,
          fileName: 'data.csv',
          pullRequest: null,
        },
      ],
      files: [
        {
          fileId: 'f1',
          fileName: "it's.md",
          contentType: 'text/markdown',
          sizeBytes: 10,
          artifactId: null,
          url: 'https://h.test/v1/routine-runs/r1/inputs/f1',
        },
        {
          fileId: 'f2',
          fileName: 'data.csv',
          contentType: 'text/csv',
          sizeBytes: 3,
          artifactId: 'art-2',
          url: 'https://h.test/v1/routine-runs/r1/inputs/f2',
        },
      ],
    };
    const text = routineText(
      task,
      [],
      none,
      { ...target, callback: { url: 'https://h.test/report', token: 'tok' } },
      inputs,
    );

    expect(text.length).toBeLessThanOrEqual(MAX_ROUTINE_TEXT);
    expect(text).toContain('## Input artifacts');
    expect(text).toContain(
      '- Spec (text, deliverable spec, from task task-1), cut short:',
    );
    expect(text).toContain('<input-artifact id="art-1">');
    expect(text).not.toContain('z</input-artifact>\n</input-artifact>');
    expect(text).toContain(
      "- Data (file, from task task-1): the file data.csv; download it with `curl -sSLf -H 'Authorization: Bearer tok' -o 'data.csv' 'https://h.test/v1/routine-runs/r1/inputs/f2'`",
    );
    expect(text).toContain('## Input files');
    expect(text).toContain(
      "-o 'it_s.md' 'https://h.test/v1/routine-runs/r1/inputs/f1'",
    );
  });

  it('refuses a brief that alone is too long', () => {
    expect(() =>
      routineText(
        taskWith({ description: 'y'.repeat(MAX_ROUTINE_TEXT) }),
        [],
        none,
        target,
      ),
    ).toThrow(/more than a routine takes/);
  });
});

describe('HttpRoutineApi', () => {
  let server: Server;
  let base: string;
  let answer: {
    status: number;
    body: unknown;
    headers?: Record<string, string>;
  };
  const received: {
    url?: string;
    headers: Record<string, unknown>;
    body: string;
  }[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        received.push({ url: request.url, headers: request.headers, body });
        response.writeHead(answer.status, {
          'content-type': 'application/json',
          ...answer.headers,
        });
        response.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it('starts a routine with its token and the text', async () => {
    answer = {
      status: 200,
      body: {
        type: 'routine_fire',
        claude_code_session_id: 'session_1',
        claude_code_session_url: 'https://claude.ai/code/session_1',
      },
    };

    const started = await new HttpRoutineApi(base).fire(
      'trig_abc',
      'sk-ant-oat01-x',
      'Do it',
    );

    expect(started).toEqual({
      sessionId: 'session_1',
      sessionUrl: 'https://claude.ai/code/session_1',
    });
    const request = received.at(-1)!;
    expect(request.url).toBe('/v1/claude_code/routines/trig_abc/fire');
    expect(request.headers.authorization).toBe('Bearer sk-ant-oat01-x');
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
    expect(JSON.parse(request.body)).toEqual({ text: 'Do it' });
  });

  it('turns a refused token into access_denied', async () => {
    answer = { status: 401, body: { error: { message: 'invalid token' } } };

    await expect(
      new HttpRoutineApi(base).fire('trig_abc', 'bad', 'Do it'),
    ).rejects.toMatchObject({ reason: 'access_denied', retryable: false });
  });

  it('says how long to wait on a 429', async () => {
    answer = { status: 429, body: {}, headers: { 'retry-after': '7' } };

    await expect(
      new HttpRoutineApi(base).fire('trig_abc', 'x', 'Do it'),
    ).rejects.toMatchObject({ retryAfterMs: 7000 });
  });

  it('refuses a paused routine without retrying', async () => {
    answer = { status: 400, body: { error: { message: 'routine is paused' } } };

    await expect(
      new HttpRoutineApi(base).fire('trig_abc', 'x', 'Do it'),
    ).rejects.toMatchObject({ reason: 'infrastructure', retryable: false });
  });

  it("never retries when it can't tell whether the routine started", async () => {
    await expect(
      new HttpRoutineApi('http://127.0.0.1:1').fire('trig_abc', 'x', 'Do it'),
    ).rejects.toMatchObject({ reason: 'infrastructure', retryable: false });
  });

  describe('policies', () => {
    const report = {
      outcome: 'completed' as const,
      summary: 'Fixed the alignment.',
      artifacts: [
        { kind: 'text' as const, title: 'Notes', content: 'secret-123' },
      ],
    };

    it('checks the payload and the report, with the engine in the metadata', async () => {
      const seen: { input: unknown[]; output: unknown[] } = {
        input: [],
        output: [],
      };
      const policies = new ScriptedPolicyChecks(
        (context) => {
          seen.input.push(context);
          return {
            decision: 'redact',
            redactions: [
              {
                field: 'messages.0.content',
                strategy: 'replace',
                pattern: 'misaligned',
                replacement: '[x]',
              },
            ],
          };
        },
        (context) => {
          seen.output.push(context);
          return { decision: 'allow' };
        },
      );
      const { runs, api, runtime, input } = setup(undefined, policies);
      api.onFire = () => setTimeout(() => runs.report('run-1', report));

      const result = await runtime.run(input());

      expect(result.outcome).toBe('completed');
      expect(policies.runs[0]).toMatchObject({
        engine: 'routine',
        taskId: 'task-1',
      });
      expect(seen.input[0]).toMatchObject({
        metadata: { runtime_engine: 'routine', execution_id: 'execution-1' },
      });
      // What's sent is what the policies left.
      expect(api.fired[0].text).toContain('The button is [x].');
      expect(api.fired[0].text).not.toContain('misaligned');
      expect(seen.output).toEqual([
        expect.objectContaining({
          response: { role: 'assistant', content: 'Fixed the alignment.' },
        }),
        expect.objectContaining({
          response: { role: 'assistant', content: 'secret-123' },
          artifact: { title: 'Notes', kind: 'text' },
        }),
      ]);
    });

    it('starts nothing when the payload is denied', async () => {
      const policies = new ScriptedPolicyChecks(
        () => ({ decision: 'deny', reason: 'No routines here' }),
        () => ({ decision: 'allow' }),
      );
      const { runs, api, runtime, input } = setup(undefined, policies);

      const error = await runtime.run(input()).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(RunnerFailure);
      expect(error).toMatchObject({
        reason: 'policy_denied',
        retryable: false,
      });
      expect((error as Error).message).toContain('No routines here');
      expect(api.fired).toHaveLength(0);
      expect(runs.rows.get('run-1')?.status).toBe('failed');
    });

    it('fails the task when the report is denied, keeping none of its artifacts', async () => {
      const policies = new ScriptedPolicyChecks(
        () => ({ decision: 'allow' }),
        (context) =>
          context.response.content.includes('secret')
            ? { decision: 'deny', reason: 'A secret in the output' }
            : { decision: 'allow' },
      );
      const { runs, api, runtime, submitted, input } = setup(
        undefined,
        policies,
      );
      api.onFire = () => setTimeout(() => runs.report('run-1', report));

      const error = await runtime.run(input()).catch((e: unknown) => e);

      expect(error).toMatchObject({
        reason: 'policy_denied',
        retryable: false,
      });
      expect(submitted).toEqual([]);
    });
  });
});

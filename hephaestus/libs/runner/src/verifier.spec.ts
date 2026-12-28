import type { ApiTypes } from '@hephaestus/core';

import { NoJudges } from './judges.js';
import type { Sandbox } from './sandbox-provisioner.js';
import { Verifier } from './verifier.js';

const criterion = (deliverable: string): ApiTypes.AcceptanceCriterion => ({
  key: `deliverable.${deliverable}`,
  description: `Deliverable ${deliverable}`,
  check: { type: 'artifact', deliverable },
  source: 'deliverable',
});

const artifact = (
  overrides: Partial<ApiTypes.ArtifactResponse>,
): ApiTypes.ArtifactResponse =>
  ({
    kind: 'text',
    status: 'pending',
    primary: false,
    title: 'x',
    deliverableKey: null,
    ...overrides,
  }) as ApiTypes.ArtifactResponse;

/** A sandbox whose `git rev-list --count` answers `stdout`. */
function sandboxCounting(stdout: string, exitCode = 0) {
  const calls: { command: string; args: string[] }[] = [];
  const sandbox = {
    agentSandbox: {
      executeCommand: (command: string, args: string[]) => {
        calls.push({ command, args });
        return Promise.resolve({ exitCode, stdout, stderr: 'boom' });
      },
    },
  } as unknown as Sandbox;
  return { sandbox, calls };
}

describe('Verifier: deliverables', () => {
  const verifier = new Verifier(new NoJudges());
  const deliverables: ApiTypes.TaskDeliverable[] = [
    { key: 'notes', kind: 'text', description: 'Notes' },
    { key: 'pr', kind: 'pull_request', description: 'The fix' },
  ];

  it('passes a deliverable an artifact was submitted for, not a partial one', async () => {
    const [passed] = await verifier.verify({
      criteria: [criterion('notes')],
      deliverables,
      artifacts: [artifact({ deliverableKey: 'notes' })],
      sandbox: null,
    });
    expect(passed.outcome).toBe('passed');
    const [failed] = await verifier.verify({
      criteria: [criterion('notes')],
      deliverables,
      artifacts: [artifact({ deliverableKey: 'notes', status: 'partial' })],
      sandbox: null,
    });
    expect(failed).toMatchObject({
      outcome: 'failed',
      output:
        'Nothing was submitted for the deliverable notes (set deliverable: "notes" when submitting it).',
    });
  });

  it('passes a pull request deliverable when the run committed on top of its base', async () => {
    const { sandbox, calls } = sandboxCounting('2\n');
    const [passed] = await verifier.verify({
      criteria: [criterion('pr')],
      deliverables,
      artifacts: [],
      sandbox,
      repository: { path: '/workspace/repo', baseSha: 'abc' },
    });
    expect(passed).toMatchObject({
      outcome: 'passed',
      output: '2 commits for the pull request.',
    });
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['-C', '/workspace/repo', 'rev-list', '--count', 'abc..HEAD'],
      },
    ]);

    const [nothing] = await verifier.verify({
      criteria: [criterion('pr')],
      deliverables,
      artifacts: [],
      sandbox: sandboxCounting('0').sandbox,
      repository: { path: '/workspace/repo', baseSha: 'abc' },
    });
    expect(nothing.outcome).toBe('failed');
    const [noRepository] = await verifier.verify({
      criteria: [criterion('pr')],
      deliverables,
      artifacts: [],
      sandbox: null,
    });
    expect(noRepository.output).toContain('has no repository to commit in');
  });

  it("passes a routine's pull request deliverable on what it pushed", async () => {
    const { sandbox, calls } = sandboxCounting('0');
    const [pushed] = await verifier.verify({
      criteria: [criterion('pr')],
      deliverables,
      artifacts: [],
      sandbox,
      // The checks' checkout is at the pushed head: nothing on top of it.
      repository: { path: '/workspace/repo', baseSha: 'f'.repeat(40) },
      pushed: { headSha: 'f'.repeat(40) },
    });
    expect(pushed).toMatchObject({
      outcome: 'passed',
      output: `Pushed to the task's branch (${'f'.repeat(12)}) for the pull request.`,
    });
    expect(calls).toEqual([]);
    const [nothing] = await verifier.verify({
      criteria: [criterion('pr')],
      deliverables,
      artifacts: [],
      sandbox: null,
      pushed: null,
    });
    expect(nothing.outcome).toBe('failed');
  });

  it("throws when git can't count the commits (never a pass)", async () => {
    await expect(
      verifier.verify({
        criteria: [criterion('pr')],
        deliverables,
        artifacts: [],
        sandbox: sandboxCounting('', 128).sandbox,
        repository: { path: '/workspace/repo', baseSha: 'abc' },
      }),
    ).rejects.toThrow("Couldn't count the commits");
  });
});

describe('Verifier: commands', () => {
  const verifier = new Verifier(new NoJudges());
  const tests: ApiTypes.AcceptanceCriterion = {
    key: 'tests',
    description: 'The tests pass',
    check: { type: 'command', command: 'composer test' },
    source: 'task',
  };

  const run = async (repository: { path: string; baseSha: string } | null) => {
    const executeCommand = vi.fn(() =>
      Promise.resolve({ exitCode: 1, stdout: '1 failed', stderr: '' }),
    );
    const [result] = await verifier.verify({
      criteria: [tests],
      artifacts: [],
      sandbox: { agentSandbox: { executeCommand } } as unknown as Sandbox,
      repository,
    });
    return { result, executeCommand };
  };

  it("runs in the task's repository, and a failure carries the output", async () => {
    const { result, executeCommand } = await run({
      path: '/workspace/repo',
      baseSha: 'abc',
    });
    expect(executeCommand).toHaveBeenCalledWith('composer test', [], {
      timeout: 300_000,
      cwd: '/workspace/repo',
    });
    expect(result).toMatchObject({
      outcome: 'failed',
      output: 'Exit code 1.\n1 failed',
    });
  });

  it('runs where the sandbox starts without a repository', async () => {
    const { executeCommand } = await run(null);
    expect(executeCommand).toHaveBeenCalledWith('composer test', [], {
      timeout: 300_000,
    });
  });
});

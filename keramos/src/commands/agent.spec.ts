import { MemoryTokenStore } from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { FakeServices } from '../testing/fake-services.js';
import { Sandbox } from '../testing/sandbox.js';

const ACME = '0193c0de-0000-7000-8000-000000000001';
const PLATFORM = '0193c0de-0000-7000-8000-0000000000a1';
const BOT = '0193c0de-0000-7000-8000-0000000000b1';

describe('agent', () => {
  let pistis: FakePistis;
  let polis: FakePolis;
  let services: FakeServices;
  let sandbox: Sandbox;

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    polis = await new FakePolis(pistis).start();
    services = await new FakeServices().start();
    polis.add({ id: ACME, name: 'Acme', slug: 'acme' }, ['owner']);
    polis.addProject(ACME, {
      id: PLATFORM,
      name: 'Platform team',
      slug: 'platform-team',
    });
    pistis.serviceAccounts.set(ACME, [
      { id: BOT, name: 'ci-bot', status: 'active' },
    ]);
    sandbox = new Sandbox();
    sandbox.tokenStore = new MemoryTokenStore();
    sandbox.openBrowser = (url) => pistis.browser(url);
    sandbox.pollIntervalMs = 1;
    await sandbox.run('config', 'set', 'services.pistis.url', pistis.url);
    await sandbox.run('config', 'set', 'services.polis.url', polis.url);
    for (const service of ['agora', 'hephaestus'])
      await sandbox.run(
        'config',
        'set',
        `services.${service}.url`,
        services.url,
      );
    expect((await sandbox.run('account', 'login')).code).toBe(0);
    expect((await sandbox.run('organization', 'use', 'acme')).code).toBe(0);
  });

  afterEach(async () => {
    await services.stop();
    await polis.stop();
    await pistis.stop();
  });

  it('lists the agents and shows one with its versions, by name or ID', async () => {
    const triage = services.addAgent(ACME, { name: 'Triage' }, [
      'published',
      'draft',
    ]);
    services.addAgent(ACME, { name: 'Old', status: 'archived' });

    const list = await sandbox.run('agent', 'list');
    expect(list.code).toBe(0);
    expect(list.stdout).toMatch(/Triage\s+active\s+yes/);
    expect(list.stdout).not.toContain('Old');
    expect(list.stdout).toContain('1 archived not shown');
    const json = await sandbox.run(
      '--output',
      'json',
      'agent',
      'list',
      '--archived',
    );
    expect(JSON.parse(json.stdout).items).toHaveLength(2);

    const show = await sandbox.run('agent', 'show', 'Triage');
    expect(show.code).toBe(0);
    expect(show.stdout).toContain('Published:   1');
    expect(show.stdout).toMatch(/2\s+draft\s+anthropic\/claude/);
    const byId = await sandbox.run(
      '--output',
      'json',
      'agent',
      'show',
      triage.id,
    );
    expect(JSON.parse(byId.stdout)).toMatchObject({
      id: triage.id,
      versions: [{ version: 2 }, { version: 1 }],
    });

    expect((await sandbox.run('agent', 'show', 'Nobody')).code).toBe(4);
    services.addAgent(ACME, { name: 'Triage' });
    const twice = await sandbox.run('agent', 'show', 'Triage');
    expect(twice.code).toBe(2);
    expect(twice.stderr).toContain('2 agents are named "Triage"');
  });

  it('creates an agent from flags, or from a file with its version, and publishes it', async () => {
    const plain = await sandbox.run(
      'agent',
      'create',
      'Bug fixer',
      '--description',
      'Fixes bugs',
    );
    expect(plain.code).toBe(0);
    expect(plain.stdout).toContain('Created the agent Bug fixer');
    expect(services.agents.get(ACME)![0]).toMatchObject({
      name: 'Bug fixer',
      description: 'Fixes bugs',
      versions: [],
    });

    sandbox.write(
      'work/agents/reviewer.yaml',
      [
        'name: Reviewer',
        'description: Reviews pull requests',
        'version:',
        '  instructions: Review it.',
        '  model: { provider: anthropic, model: claude }',
        '  capabilities: []',
        '  tools: []',
        '  skills: []',
        '  runtime: { provider: mastra, executionMode: standard, sandboxRequired: false }',
      ].join('\n'),
    );
    const file = await sandbox.run(
      'agent',
      'create',
      '--file',
      'agents/reviewer.yaml',
      '--publish',
    );
    expect(file.code).toBe(0);
    expect(file.stdout).toContain('Published its version 1');
    const reviewer = services.agents.get(ACME)![1]!;
    expect(reviewer.latestVersionId).toBe(reviewer.versions[0]!.id);
    expect(reviewer.versions[0]!.body).toMatchObject({
      instructions: 'Review it.',
    });

    // A file Agora's schema refuses is refused here, before any call.
    sandbox.write('work/agents/bad.yaml', 'name: Bad\nversion:\n  model: 3\n');
    const bad = await sandbox.run(
      'agent',
      'create',
      '--file',
      'agents/bad.yaml',
    );
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain("agents/bad.yaml isn't an agent file");
    expect(bad.stderr).toContain('version.model');
    expect(services.agents.get(ACME)).toHaveLength(2);

    // Agora refusing the version says the agent was made already.
    sandbox.write(
      'work/agents/unknown.yaml',
      (await import('node:fs'))
        .readFileSync(`${sandbox.root}/work/agents/reviewer.yaml`, 'utf8')
        .replace('name: Reviewer', 'name: Unknown')
        .replace('model: claude', 'model: unknown'),
    );
    const refused = await sandbox.run(
      'agent',
      'create',
      '--file',
      'agents/unknown.yaml',
    );
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('No such model in Pylon.');
    expect(refused.stderr).toContain('was created without a version');
  });

  it('publishes the latest draft, deprecates the published version, archives', async () => {
    const agent = services.addAgent(ACME, { name: 'Triage' }, [
      'published',
      'draft',
      'draft',
    ]);

    const publish = await sandbox.run('agent', 'publish', 'Triage');
    expect(publish.code).toBe(0);
    expect(publish.stdout).toContain('Published version 3 of Triage');
    expect(agent.versions.map((v) => v.status)).toEqual([
      'deprecated',
      'draft',
      'published',
    ]);
    const chosen = await sandbox.run(
      'agent',
      'publish',
      'Triage',
      '--agent-version',
      '2',
    );
    expect(chosen.code).toBe(0);
    expect(agent.latestVersionId).toBe(agent.versions[1]!.id);

    const deprecate = await sandbox.run('agent', 'deprecate', 'Triage');
    expect(deprecate.code).toBe(0);
    expect(deprecate.stdout).toContain('it has no published version now');
    expect(agent.latestVersionId).toBeNull();
    const none = await sandbox.run('agent', 'deprecate', 'Triage');
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('no published version to deprecate');
    expect((await sandbox.run('agent', 'publish', 'Triage')).code).toBe(1);

    expect((await sandbox.run('agent', 'archive', agent.id)).code).toBe(0);
    expect(agent.status).toBe('archived');
    const again = await sandbox.run('agent', 'archive', agent.id);
    expect(again.stdout).toContain('archived already');
  });

  it('runs an agent on a task in the current project and follows it to the end', async () => {
    services.addAgent(ACME, { name: 'Triage' }, ['published']);
    expect((await sandbox.run('project', 'use', 'platform-team')).code).toBe(0);

    // A task runs as a service account, never as the person.
    const nobody = await sandbox.run(
      'agent',
      'run',
      'Triage',
      'Sort the issues',
    );
    expect(nobody.code).toBe(2);
    expect(nobody.stderr).toContain('Pass `--as` with one of: ci-bot');

    const ran = await sandbox.run(
      'agent',
      'run',
      'Triage',
      'Sort the issues',
      '--as',
      'ci-bot',
      '--description',
      'The new ones',
    );
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('--- execution 1');
    expect(ran.stdout).toContain('Started the agent.');
    expect(ran.stdout).toContain('search_knowledge: Searched the knowledge.');
    expect(ran.stdout).toContain('Moved to verifying.');
    expect(ran.stdout).toContain('--- task succeeded');
    expect(ran.stdout).toContain(
      'succeeded. Its result is the artifact artifact-1',
    );
    // Every event once, in order.
    expect(ran.stdout.match(/Started the agent\./g)).toHaveLength(1);
    expect(ran.stdout.indexOf('Started')).toBeLessThan(
      ran.stdout.indexOf('verifying'),
    );
    expect(services.created).toEqual([
      {
        body: {
          title: 'Sort the issues',
          description: 'The new ones',
          agentId: services.agents.get(ACME)![0]!.id,
          serviceAccountId: BOT,
        },
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    ]);
  });

  it('ends with exit code 1 for a failed task, stops at a review, and detaches', async () => {
    services.addAgent(ACME, { name: 'Triage' }, ['published']);
    await sandbox.run('project', 'use', 'platform-team');

    services.taskPlan = ['running', 'failed'];
    const failed = await sandbox.run(
      '--output',
      'json',
      'agent',
      'run',
      'Triage',
      'Sort',
      '--as',
      BOT,
    );
    expect(failed.code).toBe(1);
    expect(JSON.parse(failed.stdout)).toMatchObject({ status: 'failed' });
    // The activity goes to stderr in JSON mode, with the error.
    expect(failed.stderr).toContain('error: The agent gave up.');
    expect(failed.stderr).toContain('failed (agent_failed)');

    services.taskPlan = ['running', 'awaiting_review'];
    const review = await sandbox.run(
      'agent',
      'run',
      'Triage',
      'Sort',
      '--as',
      BOT,
    );
    expect(review.code).toBe(0);
    expect(review.stdout).toContain('waits for a review');

    const detached = await sandbox.run(
      '--output',
      'json',
      'agent',
      'run',
      'Triage',
      'Sort',
      '--as',
      'ci-bot',
      '--detach',
    );
    expect(detached.code).toBe(0);
    expect(JSON.parse(detached.stdout)).toMatchObject({ status: 'queued' });

    // An unpublished agent is Hephaestus's refusal, passed on.
    services.addAgent(ACME, { name: 'Draft only' }, ['draft']);
    const unpublished = await sandbox.run(
      'agent',
      'run',
      'Draft only',
      'Sort',
      '--as',
      'ci-bot',
    );
    expect(unpublished.code).toBe(1);
    expect(unpublished.stderr).toContain('no published version');
  });

  it('needs a project to run in', async () => {
    services.addAgent(ACME, { name: 'Triage' }, ['published']);
    const none = await sandbox.run(
      'agent',
      'run',
      'Triage',
      'Sort',
      '--as',
      'ci-bot',
    );
    expect(none.code).toBe(2);
    expect(none.stderr).toContain('No project');
  });
});

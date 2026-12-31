import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { MemoryTokenStore } from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { Sandbox } from '../testing/sandbox.js';

const ACME = '0193c0de-0000-7000-8000-000000000001';
const PLATFORM_TEAM = '0193c0de-0000-7000-8000-0000000000a1';

describe('workspace init', () => {
  let pistis: FakePistis;
  let polis: FakePolis;
  let sandbox: Sandbox;

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    polis = await new FakePolis(pistis).start();
    polis.add({ id: ACME, name: 'Acme', slug: 'acme' }, ['owner']);
    polis.addProject(ACME, { id: 'p-0', name: 'Other', slug: 'other' });
    polis.addProject(ACME, {
      id: PLATFORM_TEAM,
      name: 'Platform team',
      slug: 'platform-team',
    });
    sandbox = new Sandbox();
    sandbox.tokenStore = new MemoryTokenStore();
    sandbox.openBrowser = (url) => pistis.browser(url);
    await sandbox.run('config', 'set', 'services.pistis.url', pistis.url);
    await sandbox.run('config', 'set', 'services.polis.url', polis.url);
  });

  afterEach(async () => {
    await polis.stop();
    await pistis.stop();
  });

  const file = (directory = sandbox.cwd) =>
    readFileSync(join(directory, 'keramos.yaml'), 'utf8');
  const signInTo = async (organization?: string) =>
    expect(
      (
        await sandbox.run(
          ...(organization ? ['--organization', organization] : []),
          'account',
          'login',
        )
      ).code,
    ).toBe(0);

  it('writes a commented keramos.yaml and nothing else, with nothing given', async () => {
    const ran = await sandbox.run('workspace', 'init');
    expect(ran.code).toBe(0);
    expect(file()).toBe(
      [
        '# keramos.yaml: written by `keramos workspace init`, then edited.',
        '# The organization and project in Polis this workspace belongs to, by slug',
        '# or ID. Committed with the workspace: never a credential (keramos/CLAUDE.md).',
        '# organization: acme',
        '# project: platform-team',
        '',
      ].join('\n'),
    );
    expect(ran.stdout).toContain('Wrote keramos.yaml.');
    expect(ran.stdout).toContain('keramos config set --local organization');
    expect(polis.requests).toEqual([]);
  });

  it('writes them unchecked, and says so, when not signed in', async () => {
    const ran = await sandbox.run(
      '--organization',
      'acme',
      '--project',
      'whatever',
      'workspace',
      'init',
      'agents-repo',
    );
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('Not signed in');
    expect(parse(file(join(sandbox.cwd, 'agents-repo')))).toEqual({
      organization: 'acme',
      project: 'whatever',
    });
    expect(ran.stdout).toContain('Wrote agents-repo/keramos.yaml.');
    expect(ran.stdout).toContain('acme (unchecked)');
    expect(polis.requests).toEqual([]);
  });

  it('checks the organization and project in Polis when signed in, writing their slugs', async () => {
    await signInTo('acme');
    const ran = await sandbox.run(
      '--output',
      'json',
      '--organization',
      ACME,
      '--project',
      PLATFORM_TEAM,
      'workspace',
      'init',
    );
    expect(ran.code).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual({
      path: join(sandbox.cwd, 'keramos.yaml'),
      organization: 'acme',
      project: 'platform-team',
      checked: { organization: true, project: true },
    });
    expect(parse(file())).toEqual({
      organization: 'acme',
      project: 'platform-team',
    });
    // Both pages of projects read.
    expect(
      polis.requests.filter(
        (r) => r === `GET /v1/organizations/${ACME}/projects`,
      ),
    ).toHaveLength(2);
  });

  it("refuses an organization or project Polis doesn't know, writing nothing", async () => {
    await signInTo('acme');
    const project = await sandbox.run(
      '--organization',
      'acme',
      '--project',
      'nope',
      'workspace',
      'init',
    );
    expect(project.code).toBe(4);
    expect(project.stderr).toContain('no project "nope" in acme');

    const organization = await sandbox.run(
      '--organization',
      'globex',
      'workspace',
      'init',
    );
    expect(organization.code).toBe(4);
    expect(existsSync(join(sandbox.cwd, 'keramos.yaml'))).toBe(false);
  });

  it('checks the organization but not the project without a sign-in to it', async () => {
    await signInTo();
    const ran = await sandbox.run(
      '--organization',
      'acme',
      '--project',
      'platform-team',
      'workspace',
      'init',
    );
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('keramos organization use acme');
    expect(ran.stdout).toContain('Organization: acme\n');
    expect(ran.stdout).toContain('platform-team (unchecked)');
  });

  it('takes the profile organization, and refuses a project without one', async () => {
    await sandbox.run('config', 'set', 'organization', 'acme');
    expect((await sandbox.run('workspace', 'init')).code).toBe(0);
    expect(parse(file())).toEqual({ organization: 'acme' });

    const lone = new Sandbox();
    const ran = await lone.run('--project', 'p', 'workspace', 'init');
    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain('--organization');
  });

  it('refuses a directory that has a keramos.yaml, and ignores one above', async () => {
    sandbox.write('work/keramos.yaml', 'organization: acme\n');
    const again = await sandbox.run('workspace', 'init');
    expect(again.code).toBe(2);
    expect(again.stderr).toContain('exists already');
    expect(file()).toBe('organization: acme\n');

    const ran = await sandbox.run('workspace', 'init', 'inner');
    expect(ran.code).toBe(0);
    expect(ran.stderr).toContain('inside the workspace');
    expect(parse(file(join(sandbox.cwd, 'inner')))).toBeNull();
  });

  it('refuses a file as the directory', async () => {
    sandbox.write('work/readme', 'hi');
    expect((await sandbox.run('workspace', 'init', 'readme')).code).toBe(2);
  });
});

import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { MemoryTokenStore } from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { Sandbox } from '../testing/sandbox.js';

const ACME = '0193c0de-0000-7000-8000-000000000001';
const GLOBEX = '0193c0de-0000-7000-8000-000000000002';
const PLATFORM = '0193c0de-0000-7000-8000-0000000000a1';
const LEGACY = '0193c0de-0000-7000-8000-0000000000a2';

describe('project', () => {
  let pistis: FakePistis;
  let polis: FakePolis;
  let sandbox: Sandbox;

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    polis = await new FakePolis(pistis).start();
    polis.add({ id: ACME, name: 'Acme', slug: 'acme' }, ['owner']);
    polis.add({ id: GLOBEX, name: 'Globex', slug: 'globex' }, ['member']);
    polis.addProject(ACME, {
      id: PLATFORM,
      name: 'Platform team',
      slug: 'platform-team',
      description: 'Our agents',
    });
    polis.addProject(ACME, {
      id: LEGACY,
      name: 'Legacy',
      slug: 'legacy',
      status: 'archived',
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

  /** Signed in to Acme, and using it. */
  const useAcme = async () => {
    expect((await sandbox.run('account', 'login')).code).toBe(0);
    expect((await sandbox.run('organization', 'use', 'acme')).code).toBe(0);
  };
  const profile = () =>
    (
      parse(readFileSync(sandbox.configFile, 'utf8')) as {
        profiles: Record<string, Record<string, string>>;
      }
    ).profiles.local!;

  it('needs an organization, and a sign-in to it', async () => {
    const none = await sandbox.run('project', 'list');
    expect(none.code).toBe(2);
    expect(none.stderr).toContain('--organization');

    expect((await sandbox.run('account', 'login')).code).toBe(0);
    const notIn = await sandbox.run(
      '--organization',
      'acme',
      'project',
      'list',
    );
    expect(notIn.code).toBe(3);
    expect(notIn.stderr).toContain(`keramos organization use ${ACME}`);
  });

  describe('list', () => {
    it("lists the organization's projects, the archived ones on request", async () => {
      await useAcme();
      await sandbox.run('config', 'set', 'project', 'platform-team');
      const ran = await sandbox.run('project', 'list');
      expect(ran.code).toBe(0);
      expect(ran.stdout.split('\n')).toEqual([
        '   SLUG           NAME           STATUS  ID',
        `*  platform-team  Platform team  active  ${PLATFORM}`,
        '1 archived not shown: `--archived` shows them.',
        '',
      ]);
      const all = JSON.parse(
        (await sandbox.run('--output', 'json', 'project', 'list', '--archived'))
          .stdout,
      ) as { items: { id: string }[]; nextCursor: null };
      expect(all.items.map((p) => p.id)).toEqual([PLATFORM, LEGACY]);
      expect(all.nextCursor).toBeNull();
    });

    it('says so when there are none', async () => {
      await useAcme();
      const ran = await sandbox.run(
        '--organization',
        'globex',
        'project',
        'list',
      );
      // Not signed in to Globex yet.
      expect(ran.code).toBe(3);
      expect((await sandbox.run('organization', 'use', 'globex')).code).toBe(0);
      const empty = await sandbox.run('project', 'list');
      expect(empty.stdout).toContain('There are no projects in');
      expect(empty.stdout).toContain('keramos project create');
    });
  });

  describe('show', () => {
    it('shows a project by slug, by ID, and the current one', async () => {
      await useAcme();
      const bySlug = await sandbox.run('project', 'show', 'platform-team');
      expect(bySlug.code).toBe(0);
      expect(bySlug.stdout).toContain('Platform team (platform-team)');
      expect(bySlug.stdout).toContain('Description: Our agents');

      polis.requests.length = 0;
      const byId = await sandbox.run(
        '--output',
        'json',
        'project',
        'show',
        PLATFORM,
      );
      expect(JSON.parse(byId.stdout)).toMatchObject({
        id: PLATFORM,
        organizationId: ACME,
      });
      expect(polis.requests).toEqual([
        `GET /v1/organizations/${ACME}/projects/${PLATFORM}`,
      ]);

      const none = await sandbox.run('project', 'show');
      expect(none.code).toBe(2);
      expect(none.stderr).toContain('keramos project use');
      await sandbox.run('config', 'set', 'project', PLATFORM);
      expect((await sandbox.run('project', 'show')).stdout).toContain(
        'Platform team',
      );
    });

    it("is not found when Polis doesn't know it, by slug or by ID", async () => {
      await useAcme();
      for (const reference of [
        'nope',
        '0193c0de-0000-7000-8000-0000000000ff',
      ]) {
        const ran = await sandbox.run('project', 'show', reference);
        expect(ran.code).toBe(4);
        expect(ran.stderr).toContain(`no project "${reference}" in acme`);
      }
    });
  });

  describe('use', () => {
    it("writes the project's ID, with its organization's, to the profile", async () => {
      await useAcme();
      const ran = await sandbox.run('project', 'use', 'platform-team');
      expect(ran.code).toBe(0);
      expect(ran.stdout).toContain(
        'Using the project Platform team (platform-team) in profile local.',
      );
      expect(profile()).toMatchObject({
        organization: ACME,
        project: PLATFORM,
      });

      // A project of the organization given by flag sets that one too.
      await sandbox.run('config', 'set', 'organization', GLOBEX);
      const flagged = await sandbox.run(
        '--organization',
        'acme',
        'project',
        'use',
        'legacy',
      );
      expect(flagged.stderr).toContain('archived');
      expect(flagged.stderr).toContain("Also set the profile's organization");
      expect(profile()).toMatchObject({ organization: ACME, project: LEGACY });
    });

    it('says when KERAMOS_PROJECT still chooses another', async () => {
      await useAcme();
      sandbox.env.KERAMOS_PROJECT = 'legacy';
      const ran = await sandbox.run('project', 'use', 'platform-team');
      expect(ran.code).toBe(0);
      expect(ran.stderr).toContain('KERAMOS_PROJECT still chooses "legacy"');
    });
  });

  describe('create', () => {
    it('creates a project with a slug from its name, and uses it on request', async () => {
      await useAcme();
      const ran = await sandbox.run(
        '--output',
        'json',
        'project',
        'create',
        'Data Pipelines',
        '--description',
        'ETL agents',
        '--use',
      );
      expect(ran.code).toBe(0);
      const created = JSON.parse(ran.stdout) as {
        id: string;
        slug: string;
        description: string;
      };
      expect(created).toMatchObject({
        slug: 'data-pipelines',
        description: 'ETL agents',
      });
      expect(profile().project).toBe(created.id);

      const taken = await sandbox.run(
        'project',
        'create',
        'Platform',
        '--slug',
        'platform-team',
      );
      expect(taken.code).toBe(1);
      expect(taken.stderr).toContain('taken');

      const text = await sandbox.run('project', 'create', 'Ops');
      expect(text.stdout).toContain('Created the project Ops (ops) in acme,');
      expect(text.stdout).toContain('keramos project use ops');

      const short = await sandbox.run('project', 'create', 'X!');
      expect(short.code).toBe(2);
      expect(short.stderr).toContain('--slug');
    });
  });

  describe('archive', () => {
    it('archives a project as read, and says when it was already', async () => {
      await useAcme();
      await sandbox.run('project', 'use', 'platform-team');
      const ran = await sandbox.run('project', 'archive', 'platform-team');
      expect(ran.code).toBe(0);
      expect(ran.stdout).toContain('Archived the project Platform team');
      expect(ran.stdout).toContain("It's the current project");
      expect(polis.projects.get(ACME)![0]).toMatchObject({
        status: 'archived',
        version: 2,
      });

      const again = await sandbox.run('project', 'archive', 'platform-team');
      expect(again.code).toBe(0);
      expect(again.stdout).toContain('archived already');

      // Never the current project by default.
      expect((await sandbox.run('project', 'archive')).code).toBe(2);
    });
  });
});

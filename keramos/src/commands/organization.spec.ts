import { parse } from 'yaml';
import { readFileSync } from 'node:fs';
import { MemoryTokenStore } from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { Sandbox } from '../testing/sandbox.js';
import { slugFrom } from './organization.js';

const ACME = '0193c0de-0000-7000-8000-000000000001';
const GLOBEX = '0193c0de-0000-7000-8000-000000000002';

describe('organization', () => {
  let pistis: FakePistis;
  let polis: FakePolis;
  let sandbox: Sandbox;
  let store: MemoryTokenStore;
  let opened: string[];

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    polis = await new FakePolis(pistis).start();
    polis.add({ id: ACME, name: 'Acme', slug: 'acme' }, ['owner', 'admin']);
    polis.add({ id: GLOBEX, name: 'Globex', slug: 'globex' }, ['member']);
    sandbox = new Sandbox();
    store = new MemoryTokenStore();
    sandbox.tokenStore = store;
    opened = [];
    sandbox.openBrowser = async (url) => {
      opened.push(new URL(url).searchParams.get('resource') ?? '');
      return pistis.browser(url);
    };
    await sandbox.run('config', 'set', 'services.pistis.url', pistis.url);
    await sandbox.run('config', 'set', 'services.polis.url', polis.url);
  });

  afterEach(async () => {
    await polis.stop();
    await pistis.stop();
  });

  const signIn = async () =>
    expect((await sandbox.run('account', 'login')).code).toBe(0);
  const profile = () =>
    (
      parse(readFileSync(sandbox.configFile, 'utf8')) as {
        profiles: Record<string, Record<string, string>>;
      }
    ).profiles.local;
  const json = <T>(stdout: string) => JSON.parse(stdout) as T;

  it('needs a sign-in', async () => {
    const ran = await sandbox.run('organization', 'list');
    expect(ran).toMatchObject({ code: 3 });
    expect(ran.stderr).toContain('keramos account login');
  });

  describe('list', () => {
    it("lists the person's memberships, following Polis's cursors, the current one marked", async () => {
      await signIn();
      await sandbox.run('config', 'set', 'organization', 'globex');
      const ran = await sandbox.run('organization', 'list');
      expect(ran.code).toBe(0);
      expect(ran.stdout.split('\n')).toEqual([
        '   SLUG    NAME    ROLES         ID',
        `   acme    Acme    owner, admin  ${ACME}`,
        `*  globex  Globex  member        ${GLOBEX}`,
        '',
      ]);
      expect(
        polis.requests.filter((r) => r === 'GET /v1/memberships'),
      ).toHaveLength(2);

      const asJson = json<{ items: { organizationId: string }[] }>(
        (await sandbox.run('--output', 'json', 'organization', 'list')).stdout,
      );
      expect(asJson.items.map((m) => m.organizationId)).toEqual([ACME, GLOBEX]);
    });

    it('says so when there are none', async () => {
      pistis.person.roles = {};
      await signIn();
      const ran = await sandbox.run('organization', 'list');
      expect(ran.stdout).toContain(
        "You're not a member of any organization. Create one",
      );
    });

    it("lists a service account's organization with KERAMOS_API_KEY", async () => {
      pistis.apiKeys.set('aos_key', {
        sub: '0193c0de-0000-7000-8000-0000000000aa',
        organizationId: GLOBEX,
      });
      sandbox.env.KERAMOS_API_KEY = 'aos_key';
      const ran = await sandbox.run('organization', 'list');
      expect(ran.code).toBe(0);
      expect(ran.stdout).toContain('globex');
      expect(ran.stdout).not.toContain('acme');
    });
  });

  describe('use', () => {
    it('signs in to the organization by slug and writes its ID to the profile', async () => {
      await signIn();
      const ran = await sandbox.run('organization', 'use', 'acme');
      expect(ran).toMatchObject({
        code: 0,
        stdout: 'Using Acme (acme) in profile local, as owner, admin.\n',
      });
      expect(opened).toEqual(['urn:aether-os', `urn:aether-os:org:${ACME}`]);
      expect(profile()?.organization).toBe(ACME);
      expect(
        Object.keys(store.entries.get(pistis.issuer)!.refreshTokens),
      ).toEqual(['urn:aether-os', `urn:aether-os:org:${ACME}`]);

      // Every command now acts with that organization's token.
      const who = json<{ organizationId: string }>(
        (await sandbox.run('--output', 'json', 'account', 'whoami')).stdout,
      );
      expect(who.organizationId).toBe(ACME);

      // Back again: the kept sign-in is refreshed, no browser.
      await sandbox.run('organization', 'use', 'globex');
      expect((await sandbox.run('organization', 'use', ACME)).code).toBe(0);
      expect(opened).toHaveLength(3);
    });

    it('takes the only membership when none is named, and asks for one among several', async () => {
      await signIn();
      const several = await sandbox.run('organization', 'use');
      expect(several).toMatchObject({ code: 2 });
      expect(several.stderr).toContain(
        "You're a member of 2 organizations: name one.",
      );

      delete pistis.person.roles[GLOBEX];
      expect((await sandbox.run('organization', 'use')).code).toBe(0);
      expect(profile()?.organization).toBe(ACME);
    });

    it("refuses an organization that isn't the person's, and drops the profile's project on a change", async () => {
      await signIn();
      const missing = await sandbox.run('organization', 'use', 'initech');
      expect(missing).toMatchObject({ code: 4 });
      expect(missing.stderr).toContain('keramos organization list');

      await sandbox.run('config', 'set', 'project', 'platform-team');
      const ran = await sandbox.run('organization', 'use', 'globex');
      expect(ran.stderr).toContain("Unset the profile's project");
      expect(profile()?.project).toBeUndefined();
    });

    it('says when KERAMOS_ORGANIZATION still decides', async () => {
      await signIn();
      sandbox.env.KERAMOS_ORGANIZATION = 'globex';
      const ran = await sandbox.run('organization', 'use', 'acme');
      expect(ran.code).toBe(0);
      expect(ran.stderr).toContain(
        'KERAMOS_ORGANIZATION still chooses "globex" here',
      );
    });

    it('signs in again when the kept sign-in has ended', async () => {
      await signIn();
      await sandbox.run('organization', 'use', 'acme');
      for (const grant of pistis.refreshTokens.values()) {
        if (grant.resource !== 'urn:aether-os') grant.revoked = true;
      }
      const ran = await sandbox.run('organization', 'use', 'acme');
      expect(ran.code).toBe(0);
      expect(ran.stderr).toContain('That sign-in has ended: signing in again.');
      expect(opened).toHaveLength(3);
    });
  });

  describe('show', () => {
    it('shows the organization with its token, else what the membership says', async () => {
      await signIn();
      const partial = await sandbox.run('organization', 'show', 'globex');
      expect(partial.code).toBe(0);
      expect(partial.stderr).toContain('Not signed in to it');
      expect(partial.stdout).toBe(
        `Globex (globex)\nID:      ${GLOBEX}\nRoles:   member\n`,
      );

      await sandbox.run('organization', 'use', 'acme');
      const full = await sandbox.run('organization', 'show');
      expect(full.stdout).toBe(
        `Acme (acme)\nID:      ${ACME}\nStatus:  active\nCreated: 2026-12-30T10:00:00.000Z\nRoles:   owner, admin\n`,
      );
      expect(
        json<{ id: string; status: string; roles: string[] }>(
          (await sandbox.run('--output', 'json', 'organization', 'show'))
            .stdout,
        ),
      ).toMatchObject({
        id: ACME,
        status: 'active',
        roles: ['owner', 'admin'],
      });
    });

    it('needs an organization', async () => {
      await signIn();
      const ran = await sandbox.run('organization', 'show');
      expect(ran).toMatchObject({ code: 2 });
      expect(ran.stderr).toContain('`keramos organization use`');
    });

    it("passes Polis's problems on, with their exit codes and the trace ID", async () => {
      await signIn();
      polis.failWith = 503;
      const ran = await sandbox.run('organization', 'list');
      expect(ran).toMatchObject({ code: 1 });
      expect(ran.stderr).toBe(
        'keramos: Polis is having a moment.\nTrace ID trace-1.\n',
      );
      const asJson = await sandbox.run(
        '--output',
        'json',
        'organization',
        'list',
      );
      expect(JSON.parse(asJson.stderr)).toMatchObject({
        code: 'UNAVAILABLE',
        traceId: 'trace-1',
        exitCode: 1,
      });

      await polis.stop();
      const down = await sandbox.run('organization', 'list');
      expect(down.stderr).toContain(`Polis can't be reached at ${polis.url}`);
    });
  });

  describe('create', () => {
    it('creates an organization with a slug from its name, the person its owner', async () => {
      await signIn();
      const ran = await sandbox.run('organization', 'create', 'Initech Labs');
      expect(ran.code).toBe(0);
      expect(ran.stdout).toContain('Created Initech Labs (initech-labs)');
      expect(ran.stdout).toContain("You're its owner.");
      expect(ran.stdout).toContain('keramos organization use initech-labs');
      expect(profile()?.organization).toBeUndefined();

      const taken = await sandbox.run(
        'organization',
        'create',
        'Another',
        '--slug',
        'initech-labs',
      );
      expect(taken).toMatchObject({ code: 1 });
      expect(taken.stderr).toContain('The slug "initech-labs" is taken.');
    });

    it('uses it with --use', async () => {
      await signIn();
      const ran = await sandbox.run(
        '--output',
        'json',
        'organization',
        'create',
        'Initech',
        '--use',
      );
      expect(ran.code).toBe(0);
      const created = json<{ id: string; slug: string }>(ran.stdout);
      expect(created.slug).toBe('initech');
      expect(profile()?.organization).toBe(created.id);
      expect(opened.at(-1)).toBe(`urn:aether-os:org:${created.id}`);
    });

    it("refuses a name that makes no slug, and Polis's refusal of a service account", async () => {
      await signIn();
      expect(
        (await sandbox.run('organization', 'create', '!!')).stderr,
      ).toContain('Pass `--slug`.');

      pistis.apiKeys.set('aos_key', {
        sub: '0193c0de-0000-7000-8000-0000000000aa',
        organizationId: GLOBEX,
      });
      sandbox.env.KERAMOS_API_KEY = 'aos_key';
      expect((await sandbox.run('organization', 'create', 'Robots')).code).toBe(
        5,
      );
    });
  });

  it('makes slugs as Polis takes them', () => {
    expect(slugFrom('Acme Corp')).toBe('acme-corp');
    expect(slugFrom('  Café — Ünïcode!  ')).toBe('cafe-unicode');
    expect(slugFrom('a'.repeat(70))).toHaveLength(63);
  });
});

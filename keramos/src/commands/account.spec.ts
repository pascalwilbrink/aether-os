import {
  CredentialStoreUnavailableError,
  MemoryTokenStore,
  type StoredSignIn,
} from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { Sandbox } from '../testing/sandbox.js';

const ORG = '0193c0de-0000-7000-8000-000000000001';
const OTHER_ORG = '0193c0de-0000-7000-8000-000000000002';

describe('account', () => {
  let pistis: FakePistis;
  let sandbox: Sandbox;
  let store: MemoryTokenStore;

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    pistis.person.roles = { [ORG]: ['owner', 'admin'] };
    sandbox = new Sandbox();
    store = new MemoryTokenStore();
    sandbox.tokenStore = store;
    sandbox.openBrowser = pistis.browser;
    expect(
      (await sandbox.run('config', 'set', 'services.pistis.url', pistis.url))
        .code,
    ).toBe(0);
  });

  afterEach(() => pistis.stop());

  const stored = (): StoredSignIn | undefined =>
    store.entries.get(pistis.issuer);
  const json = <T>(stdout: string) => JSON.parse(stdout) as T;

  describe('login', () => {
    it('signs in to the platform in the browser and keeps only the refresh token', async () => {
      const opened: string[] = [];
      sandbox.openBrowser = async (url) => {
        opened.push(url);
        return pistis.browser(url);
      };
      const ran = await sandbox.run('account', 'login');
      expect(ran).toMatchObject({
        code: 0,
        stdout:
          'Signed in as Ada Lovelace <ada@example.com> to the platform.\n',
      });
      expect(ran.stderr).toContain(
        `Opened your browser to sign in at ${pistis.issuer}`,
      );

      const url = new URL(opened[0] ?? '');
      expect(url.searchParams.get('client_id')).toBe('keramos');
      expect(url.searchParams.get('resource')).toBe('urn:aether-os');
      expect(url.searchParams.get('redirect_uri')).toMatch(
        /^http:\/\/127\.0\.0\.1:\d+\/callback$/,
      );

      expect(stored()).toEqual({
        issuer: pistis.issuer,
        sub: pistis.person.sub,
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        refreshTokens: { 'urn:aether-os': expect.any(String) },
      });
      expect(JSON.stringify(stored())).not.toContain('eyJ'); // no JWT kept
    });

    it('signs in to an organization given by ID, keeping the platform sign-in beside it', async () => {
      await sandbox.run('account', 'login');
      const ran = await sandbox.run('--organization', ORG, 'account', 'login');
      expect(ran).toMatchObject({
        code: 0,
        stdout: `Signed in as Ada Lovelace <ada@example.com> to the organization ${ORG} (owner, admin).\n`,
      });
      expect(Object.keys(stored()?.refreshTokens ?? {})).toEqual([
        'urn:aether-os',
        `urn:aether-os:org:${ORG}`,
      ]);
    });

    it('finds an organization given by slug: the platform first, then the organization', async () => {
      const polis = await new FakePolis(pistis).start();
      try {
        polis.add({ id: ORG, name: 'Acme', slug: 'acme' }, ['owner', 'admin']);
        await sandbox.run('config', 'set', 'services.polis.url', polis.url);
        const ran = await sandbox.run(
          '--organization',
          'acme',
          'account',
          'login',
        );
        expect(ran.code).toBe(0);
        expect(ran.stderr).toContain(
          'Signing in to the platform first, to find the organization "acme"',
        );
        expect(ran.stdout).toBe(
          `Signed in as Ada Lovelace <ada@example.com> to the organization ${ORG} (owner, admin).\n`,
        );
        expect(Object.keys(stored()?.refreshTokens ?? {})).toEqual([
          'urn:aether-os',
          `urn:aether-os:org:${ORG}`,
        ]);

        // Signed in already: the slug is found with the token held, one browser trip.
        const opened: string[] = [];
        sandbox.openBrowser = async (url) => {
          opened.push(url);
          return pistis.browser(url);
        };
        expect(
          (await sandbox.run('--organization', 'acme', 'account', 'login'))
            .code,
        ).toBe(0);
        expect(opened).toHaveLength(1);

        // A slug that isn't one of theirs.
        const missing = await sandbox.run(
          '--organization',
          'globex',
          'account',
          'login',
        );
        expect(missing.code).toBe(4);
        expect(missing.stderr).toContain(
          `You're not a member of an organization "globex".`,
        );
      } finally {
        await polis.stop();
      }
    });

    it('reports a refused sign-in and keeps nothing', async () => {
      const ran = await sandbox.run(
        '--organization',
        OTHER_ORG,
        'account',
        'login',
      );
      expect(ran).toMatchObject({ code: 1, stdout: '' });
      expect(ran.stderr).toContain(
        'Pistis refused the sign-in: not a member of this organization.',
      );
      expect(stored()).toBeUndefined();
    });

    it('prints the address with --no-browser, and gives up when nobody comes back', async () => {
      const browser = vi.fn(() => Promise.resolve(true));
      sandbox.openBrowser = browser;
      sandbox.loginTimeoutMs = 200;
      const ran = await sandbox.run('account', 'login', '--no-browser');
      expect(browser).not.toHaveBeenCalled();
      expect(ran.stderr).toContain(
        `Open this address in a browser to sign in:\n${pistis.issuer}/auth?`,
      );
      expect(ran).toMatchObject({
        code: 1,
        stderr: expect.stringContaining('Gave up waiting for the browser'),
      });
    });

    it('prints the address when no browser opens, and finishes when one comes back', async () => {
      sandbox.openBrowser = (url) => {
        setTimeout(() => void pistis.browser(url), 20);
        return Promise.resolve(false);
      };
      const ran = await sandbox.run('account', 'login');
      expect(ran.stderr).toContain(
        'Open this address in a browser to sign in:',
      );
      expect(ran.code).toBe(0);
    });

    it('refuses before opening a browser when there is no credential store', async () => {
      const browser = vi.fn(() => Promise.resolve(true));
      sandbox.openBrowser = browser;
      // Reading works (nothing there); keeping anything is refused.
      sandbox.tokenStore = {
        check: () =>
          Promise.reject(
            new CredentialStoreUnavailableError('no Secret Service'),
          ),
        read: () => Promise.resolve(undefined),
        write: () => Promise.reject(new Error('unreachable')),
        delete: () => Promise.reject(new Error('unreachable')),
      };
      const ran = await sandbox.run('account', 'login');
      expect(ran.code).toBe(1);
      expect(ran.stderr).toContain('no credential store on this machine');
      expect(ran.stderr).toContain('KERAMOS_API_KEY');
      expect(browser).not.toHaveBeenCalled();
    });

    it("replaces another person's sign-in to the same platform", async () => {
      await sandbox.run('--organization', ORG, 'account', 'login');
      pistis.person = {
        sub: '0193c0de-0000-7000-8000-00000000b0b0',
        name: 'Grace',
        email: 'grace@example.com',
        roles: {},
      };
      await sandbox.run('account', 'login');
      expect(stored()).toMatchObject({ sub: pistis.person.sub, name: 'Grace' });
      expect(Object.keys(stored()?.refreshTokens ?? {})).toEqual([
        'urn:aether-os',
      ]);
    });

    it("says when Pistis can't be reached", async () => {
      await sandbox.run(
        'config',
        'set',
        'services.pistis.url',
        'http://127.0.0.1:9',
      );
      const ran = await sandbox.run('account', 'login');
      expect(ran).toMatchObject({
        code: 1,
        stderr: expect.stringContaining(
          "Pistis can't be reached at http://127.0.0.1:9/oidc",
        ),
      });
    });
  });

  describe('whoami and status', () => {
    it('shows the person and their roles in the organization, refreshing (and rotating) the token', async () => {
      await sandbox.run('--organization', ORG, 'account', 'login');
      const before = stored()?.refreshTokens[`urn:aether-os:org:${ORG}`];

      const ran = await sandbox.run(
        '--organization',
        ORG,
        '--output',
        'json',
        'account',
        'whoami',
      );
      expect(ran.code).toBe(0);
      expect(json(ran.stdout)).toEqual({
        sub: pistis.person.sub,
        subType: 'user',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        organizationId: ORG,
        organizationRoles: ['owner', 'admin'],
      });
      const after = stored()?.refreshTokens[`urn:aether-os:org:${ORG}`];
      expect(after).not.toBe(before);
      expect(pistis.refreshTokens.get(before ?? '')?.revoked).toBe(true);

      const text = await sandbox.run(
        '--organization',
        ORG,
        'account',
        'whoami',
      );
      expect(text.stdout).toBe(
        `Ada Lovelace <ada@example.com> (user ${pistis.person.sub})\nOrganization: ${ORG} (owner, admin)\n`,
      );
    });

    it('is not signed in (exit code 3) before a sign-in, or to an organization it has none for', async () => {
      expect(await sandbox.run('account', 'whoami')).toMatchObject({
        code: 3,
        stderr: 'keramos: Not signed in.\nRun `keramos account login`.\n',
      });
      expect((await sandbox.run('account', 'status')).code).toBe(3);

      await sandbox.run('account', 'login');
      const status = await sandbox.run(
        '--organization',
        ORG,
        'account',
        'status',
      );
      expect(status.code).toBe(3);
      expect(status.stdout).toContain(
        `Not signed in to the organization ${ORG}`,
      );
      expect(
        (await sandbox.run('--organization', ORG, 'account', 'whoami')).code,
      ).toBe(3);
    });

    it('reports a sign-in that has ended, and forgets it', async () => {
      await sandbox.run('account', 'login');
      for (const grant of pistis.refreshTokens.values()) grant.revoked = true;
      const ran = await sandbox.run('account', 'whoami');
      expect(ran).toMatchObject({
        code: 3,
        stderr: expect.stringContaining('Your sign-in has ended'),
      });
      expect(stored()?.refreshTokens).toEqual({});
    });

    it('shows the status of a sign-in', async () => {
      await sandbox.run('account', 'login');
      const ran = await sandbox.run('--output', 'json', 'account', 'status');
      expect(ran.code).toBe(0);
      expect(json(ran.stdout)).toMatchObject({
        platform: pistis.issuer,
        signedIn: true,
        apiKey: false,
        sub: pistis.person.sub,
        resources: ['urn:aether-os'],
        resource: 'urn:aether-os',
        expiresAt: expect.stringMatching(/^\d{4}-/),
      });
    });
  });

  describe('logout', () => {
    it('revokes the sign-in at Pistis and forgets it', async () => {
      await sandbox.run('account', 'login');
      const token = stored()?.refreshTokens['urn:aether-os'] ?? '';
      const ran = await sandbox.run('account', 'logout');
      expect(ran).toMatchObject({
        code: 0,
        stdout: expect.stringContaining('Signed out of the platform.'),
      });
      expect(pistis.refreshTokens.get(token)?.revoked).toBe(true);
      expect(stored()).toBeUndefined();
      expect(await sandbox.run('account', 'logout')).toMatchObject({
        code: 0,
        stdout: 'Not signed in.\n',
      });
    });

    it('signs out of one organization, or of every one with --all', async () => {
      await sandbox.run('account', 'login');
      await sandbox.run('--organization', ORG, 'account', 'login');

      const one = await sandbox.run('--organization', ORG, 'account', 'logout');
      expect(one.stdout).toContain(
        `Signed out of the organization ${ORG}.\nStill signed in to the platform.`,
      );
      expect(Object.keys(stored()?.refreshTokens ?? {})).toEqual([
        'urn:aether-os',
      ]);

      await sandbox.run('--organization', ORG, 'account', 'login');
      const all = await sandbox.run(
        '--output',
        'json',
        'account',
        'logout',
        '--all',
      );
      expect(json(all.stdout)).toEqual({
        signedOut: ['urn:aether-os', `urn:aether-os:org:${ORG}`],
        remaining: [],
      });
      expect(stored()).toBeUndefined();
      expect(
        [...pistis.refreshTokens.values()].every((grant) => grant.revoked),
      ).toBe(true);
    });

    it("forgets the sign-in when Pistis can't be reached, saying so", async () => {
      await sandbox.run('account', 'login');
      await pistis.stop();
      const ran = await sandbox.run('account', 'logout');
      expect(ran).toMatchObject({
        code: 0,
        stdout: expect.stringContaining('Signed out of the platform.'),
      });
      expect(ran.stderr).toContain(
        "Pistis couldn't be reached to revoke the sign-in; Keramos forgot it anyway.",
      );
      expect(stored()).toBeUndefined();
    });
  });

  describe('with KERAMOS_API_KEY', () => {
    beforeEach(() => {
      pistis.apiKeys.set('aos_test', {
        sub: '0193c0de-0000-7000-8000-00000000c0c0',
        organizationId: ORG,
      });
      sandbox.env.KERAMOS_API_KEY = 'aos_test';
    });

    it("acts as the key's service account, storing nothing", async () => {
      const ran = await sandbox.run('account', 'whoami');
      expect(ran).toMatchObject({
        code: 0,
        stdout: `Service account 0193c0de-0000-7000-8000-00000000c0c0 (KERAMOS_API_KEY)\nOrganization: ${ORG} (member)\n`,
      });
      const status = await sandbox.run('--output', 'json', 'account', 'status');
      expect(json(status.stdout)).toMatchObject({
        signedIn: true,
        apiKey: true,
        organizationId: ORG,
      });
      expect(store.entries.size).toBe(0);
    });

    it('refuses to sign in, and has nothing to sign out of', async () => {
      expect(await sandbox.run('account', 'login')).toMatchObject({
        code: 2,
        stderr: expect.stringContaining('KERAMOS_API_KEY is set'),
      });
      expect(await sandbox.run('account', 'logout')).toMatchObject({
        code: 0,
        stderr: expect.stringContaining('nothing is stored'),
      });
    });

    it('is not signed in (exit code 3) with a key Pistis refuses', async () => {
      sandbox.env.KERAMOS_API_KEY = 'aos_wrong';
      expect(await sandbox.run('account', 'whoami')).toMatchObject({
        code: 3,
        stderr: expect.stringContaining('Pistis refused KERAMOS_API_KEY'),
      });
    });
  });
});

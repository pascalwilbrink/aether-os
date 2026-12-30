import { readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';
import { Sandbox } from './testing/sandbox.js';

describe('the program', () => {
  it('prints its version and help', async () => {
    const sandbox = new Sandbox();
    expect(await sandbox.run('--version')).toMatchObject({
      code: 0,
      stdout: '0.0.0-test\n',
    });
    const help = await sandbox.run('--help');
    expect(help.code).toBe(0);
    for (const resource of [
      'config',
      'profile',
      'account',
      'organization',
      'project',
      'agent',
      'knowledge',
    ]) {
      expect(help.stdout).toContain(resource);
    }
    // Run alone, Keramos and each resource show their help.
    expect(await sandbox.run()).toMatchObject({
      code: 0,
      stdout: expect.stringContaining('Usage: keramos'),
    });
    const agent = await sandbox.run('agent');
    expect(agent).toMatchObject({
      code: 0,
      stdout: expect.stringContaining('publish'),
    });
    expect(agent.stdout).not.toContain('deploy');
  });

  it('fails with exit code 2 on wrong usage', async () => {
    const sandbox = new Sandbox();
    expect(await sandbox.run('--bogus')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('--bogus'),
    });
    expect(await sandbox.run('nope')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('Keramos has no command "nope"'),
    });
    expect(await sandbox.run('agent', 'deploy')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('has no action "deploy"'),
    });
    expect(
      await sandbox.run('--output', 'yaml', 'config', 'list'),
    ).toMatchObject({ code: 2 });
  });

  it('declares the commands not built yet, each failing with exit code 2 and what it waits for', async () => {
    const sandbox = new Sandbox();
    // Beside a resource's built actions, too.
    const sync = await sandbox.run('knowledge', 'sync');
    expect(sync).toMatchObject({ code: 2, stdout: '' });
    expect(sync.stderr).toContain(
      "`keramos knowledge sync` isn't implemented yet",
    );
    expect(sync.stderr).toContain('open question 4');
    // As a problem document in JSON mode, stdout left empty.
    const json = await sandbox.run('--output', 'json', 'account', 'create');
    expect(json.stdout).toBe('');
    expect(JSON.parse(json.stderr)).toMatchObject({
      title: expect.stringContaining('account create'),
      exitCode: 2,
    });
  });
});

describe('profiles', () => {
  it('has the local profile without any file', async () => {
    const sandbox = new Sandbox();
    const list = await sandbox.run('--output', 'json', 'profile', 'list');
    expect(JSON.parse(list.stdout)).toEqual({
      items: [{ name: 'local', current: true, domain: null }],
    });
  });

  it('creates, uses and deletes profiles', async () => {
    const sandbox = new Sandbox();
    expect(
      await sandbox.run(
        'profile',
        'create',
        'production',
        '--domain',
        'aether.example.com',
      ),
    ).toMatchObject({
      code: 0,
      stdout: '',
    });
    expect((await sandbox.run('profile', 'create', 'production')).code).toBe(2);
    expect(
      (
        await sandbox.run(
          'profile',
          'create',
          'staging',
          '--domain',
          'https://x.example.com',
        )
      ).code,
    ).toBe(2);
    expect((await sandbox.run('profile', 'create', 'Bad Name')).code).toBe(2);
    expect((await sandbox.run('profile', 'use', 'staging')).code).toBe(2);

    await sandbox.run('profile', 'use', 'production');
    const list = JSON.parse(
      (await sandbox.run('--output', 'json', 'profile', 'list')).stdout,
    ) as {
      items: { name: string; current: boolean }[];
    };
    expect(list.items).toEqual([
      { name: 'local', current: false, domain: null },
      { name: 'production', current: true, domain: 'aether.example.com' },
    ]);
    expect(
      (await sandbox.run('config', 'get', 'services.agora.url')).stdout,
    ).toBe('https://agora.aether.example.com\n');
    // Pistis is at the `auth` host.
    expect(
      (await sandbox.run('config', 'get', 'services.pistis.url')).stdout,
    ).toBe('https://auth.aether.example.com\n');

    const deleted = await sandbox.run('profile', 'delete', 'production');
    expect(deleted).toMatchObject({
      code: 0,
      stderr: expect.stringContaining('local again'),
    });
    expect(
      (await sandbox.run('config', 'get', 'services.agora.url')).stdout,
    ).toBe('http://localhost:3008\n');
    expect((await sandbox.run('profile', 'delete', 'production')).code).toBe(2);
  });

  it('refuses a profile that does not exist', async () => {
    const sandbox = new Sandbox({ KERAMOS_PROFILE: 'staging' });
    expect(await sandbox.run('config', 'list')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('no profile "staging"'),
    });
  });
});

describe('config', () => {
  it('sets, gets and unsets settings in the current profile, user-readable only', async () => {
    const sandbox = new Sandbox();
    expect(
      await sandbox.run('config', 'set', 'organization', 'acme'),
    ).toMatchObject({ code: 0, stdout: '' });
    expect(
      await sandbox.run(
        'config',
        'set',
        'services.agora.url',
        'https://agora.internal/',
      ),
    ).toMatchObject({
      code: 0,
    });
    expect(parse(readFileSync(sandbox.configFile, 'utf8'))).toEqual({
      profiles: {
        local: {
          organization: 'acme',
          services: { agora: { url: 'https://agora.internal/' } },
        },
      },
    });
    expect(statSync(sandbox.configFile).mode & 0o777).toBe(0o600);

    expect(await sandbox.run('config', 'get', 'organization')).toMatchObject({
      code: 0,
      stdout: 'acme\n',
    });
    expect(
      (await sandbox.run('config', 'get', 'services.agora.url')).stdout,
    ).toBe('https://agora.internal\n');

    await sandbox.run('config', 'unset', 'organization');
    expect(await sandbox.run('config', 'get', 'organization')).toMatchObject({
      code: 1,
      stdout: '',
      stderr: expect.stringContaining("organization isn't set"),
    });
  });

  it('writes to the profile --profile names', async () => {
    const sandbox = new Sandbox();
    await sandbox.run(
      'profile',
      'create',
      'staging',
      '--domain',
      'staging.example.com',
    );
    await sandbox.run(
      '--profile',
      'staging',
      'config',
      'set',
      'project',
      'platform-team',
    );
    expect(parse(readFileSync(sandbox.configFile, 'utf8')).profiles).toEqual({
      staging: { domain: 'staging.example.com', project: 'platform-team' },
    });
  });

  it('checks keys and values', async () => {
    const sandbox = new Sandbox();
    for (const key of [
      'token',
      'apiKey',
      'api_key',
      'clientSecret',
      'password',
    ]) {
      expect(await sandbox.run('config', 'set', key, 'x')).toMatchObject({
        code: 2,
        stderr: expect.stringContaining('no credential'),
      });
    }
    expect(
      (await sandbox.run('config', 'set', 'colour', 'blue')).stderr,
    ).toContain('Unknown key');
    expect(
      (await sandbox.run('config', 'set', 'services.nowhere.url', 'https://x'))
        .stderr,
    ).toContain('doesn\'t know a service "nowhere"');
    expect((await sandbox.run('config', 'set', 'output', 'yaml')).code).toBe(2);
    expect(
      (await sandbox.run('config', 'set', 'organization', 'not a slug')).code,
    ).toBe(2);
    expect(
      (await sandbox.run('config', 'set', 'services.agora.url', 'ftp://x'))
        .code,
    ).toBe(2);
    expect(
      (
        await sandbox.run(
          'config',
          'set',
          'domain',
          'https://aether.example.com',
        )
      ).code,
    ).toBe(2);
    // Nothing was written by any of them.
    expect(await sandbox.run('config', 'get', 'organization')).toMatchObject({
      code: 1,
    });
  });

  it('writes keramos.yaml with --local, keeping its comments', async () => {
    const sandbox = new Sandbox();
    expect(
      await sandbox.run('config', 'set', 'project', 'p', '--local'),
    ).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('workspace init'),
    });
    const file = sandbox.write(
      'work/keramos.yaml',
      '# The team workspace.\norganization: acme # ours\n',
    );
    sandbox.cwd = sandbox
      .write('work/agents/.keep', '')
      .replace(/\/\.keep$/, '');
    expect(
      await sandbox.run('config', 'set', 'project', 'platform-team', '--local'),
    ).toMatchObject({ code: 0 });
    expect(readFileSync(file, 'utf8')).toBe(
      '# The team workspace.\norganization: acme # ours\nproject: platform-team\n',
    );
    expect(
      (await sandbox.run('config', 'set', 'domain', 'x.example.com', '--local'))
        .code,
    ).toBe(2);
    await sandbox.run('config', 'unset', 'organization', '--local');
    expect(readFileSync(file, 'utf8')).toBe(
      '# The team workspace.\n\nproject: platform-team\n',
    );
  });

  it('lists every setting with where it comes from', async () => {
    const sandbox = new Sandbox({ KERAMOS_PROJECT: 'from-env' });
    await sandbox.run('config', 'set', 'organization', 'acme');
    sandbox.write('work/keramos.yaml', 'organization: team-org\n');
    const listed = await sandbox.run(
      '--output',
      'json',
      '--organization',
      'flagged',
      'config',
      'list',
    );
    const { values } = JSON.parse(listed.stdout) as {
      values: { key: string; value: string; source: string }[];
    };
    expect(values).toEqual([
      { key: 'profile', value: 'local', source: 'default' },
      { key: 'domain', value: null, source: null },
      { key: 'organization', value: 'flagged', source: 'flag' },
      { key: 'project', value: 'from-env', source: 'environment' },
      { key: 'output', value: 'json', source: 'flag' },
    ]);
    const text = await sandbox.run('config', 'list');
    expect(text.stdout).toMatch(/organization\s+team-org\s+.*keramos\.yaml/);
  });

  it('reports a broken file with its path', async () => {
    const sandbox = new Sandbox();
    sandbox.write(
      'config/keramos/config.yaml',
      'profiles:\n  local:\n    token: abc\n',
    );
    expect(await sandbox.run('config', 'list')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('config.yaml'),
    });
  });
});

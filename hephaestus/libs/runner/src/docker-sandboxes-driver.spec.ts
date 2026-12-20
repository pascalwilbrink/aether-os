import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { DockerSandboxesClient } from './docker-sandboxes-client.js';
import { DockerSandboxesDriver } from './docker-sandboxes-driver.js';
import type { SandboxSpec } from './sandbox-driver.js';

const SANDBOX = '0195f2a0-0000-7000-8000-0000000000aa';

const spec = (overrides: Partial<SandboxSpec> = {}): SandboxSpec => ({
  sandboxId: SANDBOX,
  image: 'docker.io/sbx/shell:latest',
  user: '1000:1000',
  cpus: 1.5,
  memoryMb: 2048,
  pidsLimit: 256,
  workspaceMb: 1024,
  workingDirectory: '/workspace',
  labels: { 'aether-os.task-id': 't1' },
  network: { access: 'restricted', allowedHosts: ['registry.npmjs.org'] },
  ...overrides,
});

interface Received {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/**
 * Docker Sandboxes' API as the driver uses it, with commands run on this
 * machine (the sandbox's /tmp is this one's), so the exec wrapper runs.
 */
class FakeDockerSandboxes {
  received: Received[] = [];
  sandboxes = new Map<string, { id: string; display_name: string }>();
  policies = new Map<string, { id: string; display_name: string }>();
  effective = {
    mode: 'deny_all',
    allow_networks: [] as { network: string; layer: string }[],
    deny_networks: [],
  };
  tokens = 0;
  rejectNextWith401 = false;
  logs: { resource: string; decision: string }[] = [];
  inputs = ['policy_ids', 'on_timeout'];
  fileTransfers = true;

  handle(req: Received): [number, unknown, Record<string, string>?] {
    const url = new URL(req.path, 'http://x');
    const path = url.pathname;
    const json = () =>
      JSON.parse(req.body.toString('utf8')) as Record<string, unknown>;
    if (path === '/v2/auth/token') {
      this.tokens++;
      return [200, { access_token: `token-${this.tokens}` }];
    }
    if (this.rejectNextWith401) {
      this.rejectNextWith401 = false;
      return [401, { error: { code: 'unauthenticated', message: 'expired' } }];
    }
    if (path === '/v0/features') {
      return [
        200,
        {
          actions: {
            'sandbox.create': { served: true, inputs: this.inputs },
            ...(this.fileTransfers
              ? {
                  'file.get_content': { served: true },
                  'file.replace_content': { served: true },
                }
              : {}),
          },
        },
      ];
    }
    if (path === '/v0/policies' && req.method === 'GET') {
      const name = url.searchParams.get('filter')?.replace('display_name=', '');
      return [
        200,
        {
          policies: [...this.policies.values()].filter(
            (p) => p.display_name === name,
          ),
        },
      ];
    }
    if (path === '/v0/policies' && req.method === 'POST') {
      const id = `pol-${this.policies.size + 1}`;
      this.policies.set(id, {
        id,
        display_name: json().display_name as string,
      });
      return [201, { id }];
    }
    if (path.startsWith('/v0/policies/') && req.method === 'DELETE') {
      const id = path.split('/')[3];
      return this.policies.delete(id)
        ? [204, undefined]
        : [404, { error: { code: 'not_found', message: 'no' } }];
    }
    if (path === '/v0/sandboxes' && req.method === 'GET') {
      const name = url.searchParams.get('filter')?.replace('display_name=', '');
      return [
        200,
        {
          sandboxes: [...this.sandboxes.values()]
            .filter((s) => s.display_name === name)
            .map((s) => ({ ...s, status: 'running' })),
        },
      ];
    }
    if (path === '/v0/sandboxes' && req.method === 'POST') {
      const id = `sbx-${this.sandboxes.size + 1}`;
      this.sandboxes.set(id, {
        id,
        display_name: json().display_name as string,
      });
      return [
        202,
        { id, status: 'creating' },
        { location: '/v0/operations/op-1' },
      ];
    }
    if (path === '/v0/operations/op-1') {
      return [200, { id: 'op-1', status: 'succeeded', done: true }];
    }
    const sandbox = /^\/v0\/sandboxes\/([^/]+)(\/.*)?$/.exec(path);
    if (sandbox) {
      const [, id, rest = ''] = sandbox;
      if (!this.sandboxes.has(id)) {
        return [404, { error: { code: 'not_found', message: 'no sandbox' } }];
      }
      if (rest === '' && req.method === 'DELETE') {
        this.sandboxes.delete(id);
        return [204, undefined];
      }
      if (rest === '/network-policy') {
        return [200, { effective: this.effective, exact: {} }];
      }
      if (rest === '/policy-logs') {
        return [200, { policy_logs: this.logs }];
      }
      if (rest === '/files/content') {
        const file = url.searchParams.get('path') ?? '';
        if (req.method === 'PUT') {
          writeFileSync(file, req.body);
          return [200, { path: file, size_bytes: req.body.length }];
        }
        try {
          return [200, readFileSync(file)];
        } catch {
          return [404, { error: { code: 'not_found', message: 'no file' } }];
        }
      }
      if (rest === '/exec') {
        const { cmd, user, working_dir } = json() as {
          cmd: string[];
          user?: string;
          working_dir?: string;
        };
        if (user === 'root') {
          // The working directory's setup: not on this machine.
          return [
            200,
            { exit_code: 0, stdout: '', stderr: '', incomplete: false },
          ];
        }
        const run = spawnSync(cmd[0], cmd.slice(1), { cwd: working_dir });
        return [
          200,
          {
            exit_code: run.status ?? 127,
            stdout: run.stdout.toString('base64'),
            stderr: run.stderr.toString('base64'),
            incomplete: false,
          },
        ];
      }
    }
    return [
      500,
      {
        error: {
          code: 'internal',
          message: `unexpected ${req.method} ${path}`,
        },
      },
    ];
  }
}

describe('DockerSandboxesDriver', () => {
  let server: Server;
  let url: string;
  let api: FakeDockerSandboxes;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const received: Received = {
          method: req.method ?? '',
          path: req.url ?? '',
          headers: req.headers,
          body: Buffer.concat(chunks),
        };
        api.received.push(received);
        const [status, body, headers] = api.handle(received);
        const raw = Buffer.isBuffer(body)
          ? body
          : body === undefined
            ? Buffer.alloc(0)
            : Buffer.from(JSON.stringify(body));
        res.writeHead(status, {
          'content-type': 'application/json',
          ...headers,
        });
        res.end(raw);
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    api = new FakeDockerSandboxes();
  });

  const driver = () =>
    new DockerSandboxesDriver(
      new DockerSandboxesClient({
        baseUrl: url,
        tokenUrl: `${url}/v2/auth/token`,
        credentials: { username: 'aether', accessToken: 'dckr_pat_x' },
      }),
      { maxLifetimeSeconds: 3600, createTimeoutMs: 5000, user: '1000:1000' },
    );

  const requests = (method: string, path: string) =>
    api.received.filter(
      (r) =>
        r.method === method && new URL(r.path, 'http://x').pathname === path,
    );

  it('creates a restricted sandbox from a kit, with a policy of its own', async () => {
    const created = await driver().create(spec(), new AbortController().signal);

    expect(created.resourceId).toBe('sbx-1');
    const [policy] = requests('POST', '/v0/policies');
    expect(JSON.parse(policy.body.toString())).toMatchObject({
      display_name: `aether-${SANDBOX}`,
      applies_to: 'attached_sandboxes',
      rules: [
        {
          decision: 'allow',
          actions: ['connect_tcp'],
          targets: ['registry.npmjs.org:80', 'registry.npmjs.org:443'],
        },
      ],
    });
    const [create] = requests('POST', '/v0/sandboxes');
    expect(create.headers['idempotency-key']).toBe(`aether-${SANDBOX}`);
    expect(create.headers.authorization).toBe('Bearer token-1');
    expect(JSON.parse(create.body.toString())).toEqual({
      display_name: `aether-${SANDBOX}`,
      kits: [{ ref: 'docker.io/sbx/shell:latest' }],
      environment: { HOME: '/workspace' },
      labels: { 'aether-os.task-id': 't1', 'aether-os.sandbox': 'true' },
      resources: { cpus: 2, memory_mib: 2048 },
      timeout_seconds: 3600,
      on_timeout: 'delete',
      policy_ids: ['pol-1'],
    });
    // Waited for the operation, then made the working directory as root.
    expect(requests('GET', '/v0/operations/op-1')).toHaveLength(1);
    const [setup] = requests('POST', '/v0/sandboxes/sbx-1/exec');
    expect(JSON.parse(setup.body.toString())).toMatchObject({
      user: 'root',
      cmd: expect.arrayContaining(['/workspace', '1000:1000']) as unknown,
    });
    expect(created.agentSandbox.status).toBe('running');
  });

  it('finds the sandbox it made before instead of a second one', async () => {
    await driver().create(spec(), new AbortController().signal);
    await driver().create(spec(), new AbortController().signal);

    expect(requests('POST', '/v0/sandboxes')).toHaveLength(1);
    expect(requests('POST', '/v0/policies')).toHaveLength(1);
  });

  it('fails closed when the account allows every destination', async () => {
    api.effective.mode = 'allow_all';

    await expect(
      driver().create(spec(), new AbortController().signal),
    ).rejects.toThrow(/every destination.*deny-all/);
    expect(api.sandboxes.size).toBe(0);
    expect(api.policies.size).toBe(0);
  });

  it('fails closed when a sandbox without network may reach anything', async () => {
    api.effective.allow_networks = [{ network: 'pypi.org:443', layer: 'kit' }];

    await expect(
      driver().create(
        spec({ network: { access: 'none' } }),
        new AbortController().signal,
      ),
    ).rejects.toThrow(/more than nothing \(pypi\.org:443 from kit\)/);
    expect(api.sandboxes.size).toBe(0);
    expect(requests('POST', '/v0/policies')).toHaveLength(0);
  });

  it('allows only its own rules for a restricted sandbox', async () => {
    api.effective.allow_networks = [
      { network: 'registry.npmjs.org:443', layer: 'attached' },
      { network: 'github.com:443', layer: 'owner' },
    ];

    await expect(
      driver().create(spec(), new AbortController().signal),
    ).rejects.toThrow(/github\.com:443 from owner/);
  });

  it('refuses a deployment that serves no file transfers', async () => {
    api.fileTransfers = false;
    api.inputs = [];

    await expect(
      driver().create(spec(), new AbortController().signal),
    ).rejects.toThrow(
      /file\.get_content, file\.replace_content, sandbox\.create with policy_ids/,
    );
  });

  it('moves bytes in and out through files, as its user', async () => {
    const sandboxes = driver();
    await sandboxes.create(spec(), new AbortController().signal);
    const stdin = Buffer.from([0, 1, 2, 255, 10, 13]);

    const result = await sandboxes.exec(
      SANDBOX,
      ['sh', '-c', 'cat; printf done; echo oops >&2; exit 3'],
      {
        stdin,
      },
    );

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toEqual(Buffer.concat([stdin, Buffer.from('done')]));
    expect(result.stderr).toBe('oops\n');
    const exec = requests('POST', '/v0/sandboxes/sbx-1/exec').at(1);
    expect(JSON.parse(exec!.body.toString())).toMatchObject({
      user: '1000:1000',
    });
    // Its files are gone.
    const [input] = requests('PUT', '/v0/sandboxes/sbx-1/files/content');
    const path = new URL(input.path, 'http://x').searchParams.get('path')!;
    expect(() => readFileSync(path)).toThrow();
    expect(() => readFileSync(path.replace(/\.in$/, '.out'))).toThrow();
  });

  it('runs the agent’s commands through its exec', async () => {
    const { agentSandbox } = await driver().create(
      spec(),
      new AbortController().signal,
    );

    const result = await agentSandbox.executeCommand!(
      'echo',
      ["it's", '$HOME'],
      {
        env: { GREETING: 'hi' },
        cwd: '/tmp',
      },
    );
    const env = await agentSandbox.executeCommand!('echo $GREETING-$PWD', [], {
      env: { GREETING: 'hi' },
      cwd: '/tmp',
    });

    expect(result).toMatchObject({
      success: true,
      exitCode: 0,
      stdout: "it's $HOME\n",
    });
    expect(env.stdout).toBe('hi-/tmp\n');
  });

  it('reads the hosts its proxy blocked', async () => {
    const sandboxes = driver();
    await sandboxes.create(spec(), new AbortController().signal);
    api.logs = [
      { resource: 'evil.example.com:443', decision: 'blocked' },
      { resource: 'registry.npmjs.org:443', decision: 'allowed' },
      { resource: 'https://other.example.org/x', decision: 'blocked' },
    ];

    expect(await sandboxes.blockedHosts(SANDBOX)).toEqual([
      'evil.example.com',
      'other.example.org',
    ]);
    const [logs] = requests('GET', '/v0/sandboxes/sbx-1/policy-logs');
    expect(new URL(logs.path, 'http://x').searchParams.get('filter')).toBe(
      'domain=network',
    );
  });

  it('removes the sandbox and its policy, idempotently', async () => {
    const sandboxes = driver();
    await sandboxes.create(spec(), new AbortController().signal);

    await sandboxes.remove(SANDBOX);
    await sandboxes.remove(SANDBOX);
    await driver().remove(SANDBOX);

    expect(api.sandboxes.size).toBe(0);
    expect(api.policies.size).toBe(0);
    expect(requests('DELETE', '/v0/sandboxes/sbx-1')[0].path).toContain(
      'force=true',
    );
  });

  it('exchanges the access token again when the bearer token is refused', async () => {
    const sandboxes = driver();
    await sandboxes.ping();
    api.rejectNextWith401 = true;

    await sandboxes.ping();

    expect(api.tokens).toBe(2);
    expect(
      JSON.parse(requests('POST', '/v2/auth/token')[0].body.toString()),
    ).toEqual({
      identifier: 'aether',
      secret: 'dckr_pat_x',
    });
  });

  it('never runs as root', async () => {
    await expect(
      driver().create(spec({ user: '0:0' }), new AbortController().signal),
    ).rejects.toThrow('never run as root');
  });
});

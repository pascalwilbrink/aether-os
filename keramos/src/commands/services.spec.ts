import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SERVICES } from '../services.js';
import { Sandbox } from '../testing/sandbox.js';

/** Answers `/<service>/health` as each service's Krepis `HealthModule` would, or as told. */
class FakeHealth {
  readonly answers = new Map<string, { status: number; body: unknown }>();
  /** Services that never answer (timeouts). */
  readonly silent = new Set<string>();
  private server?: Server;
  url = '';

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      const [, service, path] = request.url?.split('/') ?? [];
      if (path !== 'health') {
        response.writeHead(404).end();
        return;
      }
      if (this.silent.has(service!)) return;
      const answer = this.answers.get(service!) ?? {
        status: 200,
        body: {
          status: 'ok',
          service,
          checks: {
            database: { status: 'up', required: true, latencyMs: 2 },
          },
        },
      };
      response
        .writeHead(answer.status, { 'content-type': 'application/json' })
        .end(JSON.stringify(answer.body));
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(0, '127.0.0.1', resolve),
    );
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    this.server?.closeAllConnections();
    return new Promise((resolve) => this.server!.close(() => resolve()));
  }
}

describe('services', () => {
  let health: FakeHealth;
  let sandbox: Sandbox;

  beforeEach(async () => {
    health = await new FakeHealth().start();
    sandbox = new Sandbox();
  });

  afterEach(() => health.stop());

  /** Every service at its own path of the fake. */
  const pointAll = async () => {
    for (const service of SERVICES)
      await sandbox.run(
        'config',
        'set',
        `services.${service.name}.url`,
        `${health.url}/${service.name}`,
      );
  };

  describe('list', () => {
    it("lists each service's URL and where it comes from, calling nothing", async () => {
      const local = await sandbox.run('services', 'list');
      expect(local.code).toBe(0);
      expect(local.stdout).toContain('Profile local, local development:');
      expect(local.stdout).toMatch(/polis\s+http:\/\/localhost:3001\s+local/);

      await sandbox.run(
        'profile',
        'create',
        'staging',
        '--domain',
        'aether.example.com',
      );
      await sandbox.run(
        '--profile',
        'staging',
        'config',
        'set',
        'services.agora.url',
        'https://agents.example.com/',
      );
      const ran = await sandbox.run(
        '--profile',
        'staging',
        '--output',
        'json',
        'services',
        'list',
      );
      const items = (
        JSON.parse(ran.stdout) as {
          items: { name: string; url: string; from: string }[];
        }
      ).items;
      expect(items).toHaveLength(SERVICES.length);
      expect(items.find((s) => s.name === 'pistis')).toEqual({
        name: 'pistis',
        host: 'auth',
        url: 'https://auth.aether.example.com',
        from: 'domain',
      });
      expect(items.find((s) => s.name === 'agora')).toMatchObject({
        url: 'https://agents.example.com',
        from: 'override',
      });
    });
  });

  describe('status', () => {
    it('is 0 when every service is up or degraded', async () => {
      await pointAll();
      health.answers.set('kerykes', {
        status: 200,
        body: {
          status: 'degraded',
          service: 'kerykes',
          checks: {
            database: { status: 'up', required: true, latencyMs: 1 },
            smtp: {
              status: 'down',
              required: false,
              latencyMs: 3,
              error: 'ECONNREFUSED',
            },
          },
        },
      });
      const ran = await sandbox.run('services', 'status');
      expect(ran.code).toBe(0);
      const lines = ran.stdout.trim().split('\n');
      expect(lines[0]).toMatch(/^SERVICE\s+STATUS\s+TIME\s+DOWN$/);
      expect(lines).toHaveLength(SERVICES.length + 1);
      expect(ran.stdout).toMatch(
        /kerykes\s+degraded\s+\d+ ms\s+smtp \(optional\): ECONNREFUSED/,
      );
      expect(ran.stdout).toMatch(/polis\s+ok\s+/);
    });

    it('is 1, naming them, when one is down, unreachable or not answering a report', async () => {
      await pointAll();
      health.answers.set('hephaestus', {
        status: 503,
        body: {
          status: 'down',
          service: 'hephaestus',
          checks: {
            database: { status: 'up', required: true, latencyMs: 1 },
            rabbitmq: {
              status: 'down',
              required: true,
              latencyMs: 3000,
              error: 'timed out',
            },
          },
        },
      });
      health.answers.set('seshat', { status: 404, body: 'Not Found' });
      health.silent.add('pylon');
      // A port nothing listens on any more.
      const closed = await new FakeHealth().start();
      await closed.stop();
      await sandbox.run('config', 'set', 'services.agora.url', closed.url);

      const ran = await sandbox.run(
        '--output',
        'json',
        'services',
        'status',
        'polis',
        'hephaestus',
        'seshat',
        'pylon',
        'agora',
        '--timeout',
        '0.3',
      );
      expect(ran.code).toBe(1);
      const items = (
        JSON.parse(ran.stdout) as {
          items: { service: string; status: string; error?: string }[];
        }
      ).items;
      expect(
        Object.fromEntries(items.map((i) => [i.service, i.status])),
      ).toEqual({
        polis: 'ok',
        hephaestus: 'down',
        agora: 'unreachable',
        seshat: 'unknown',
        pylon: 'unreachable',
      });
      expect(items.find((i) => i.service === 'pylon')!.error).toBe(
        'no answer within 0.3 s',
      );
      expect(items.find((i) => i.service === 'agora')!.error).toBe(
        'ECONNREFUSED',
      );
      expect(JSON.parse(ran.stderr)).toMatchObject({
        title: expect.stringContaining('4 of 5 services are not up'),
        exitCode: 1,
      });

      const text = await sandbox.run('services', 'status', 'hephaestus');
      expect(text.stdout).toMatch(
        /hephaestus\s+down\s+\d+ ms\s+rabbitmq: timed out/,
      );
      expect(text.stderr).toContain(
        '1 of 1 service is not up: hephaestus (down)',
      );
    });

    it('refuses services it does not know, and a bad timeout', async () => {
      const ran = await sandbox.run('services', 'status', 'polis', 'zeus');
      expect(ran.code).toBe(2);
      expect(ran.stderr).toContain('"zeus"');
      expect(
        (await sandbox.run('services', 'status', '--timeout', 'soon')).code,
      ).toBe(2);
    });
  });
});

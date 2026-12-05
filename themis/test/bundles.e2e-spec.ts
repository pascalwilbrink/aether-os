import { execFile, spawn } from 'node:child_process';
import type { Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, asPlatform, createApp } from './app.js';
import { tokens } from './tokens.js';

const run = promisify(execFile);

/** A set denying the tools in its params. */
const denying = (reason: string) => ({
  modules: [
    {
      path: 'tool_call.rego',
      content: `package policy.tool_call

default decision := {"decision": "allow"}

decision := {"decision": "deny", "reason": "${reason}"} if {
	input.tool_name in data.policy.params.denied
}
`,
    },
  ],
  params: { denied: ['shell'] },
});

/** Reads the whole response body as a Buffer (supertest leaves gzip alone). */
const binary = (
  response: request.Response,
  callback: (error: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('The bundle (e2e)', () => {
  let app: INestApplication<App>;
  let directory: string;
  const organizationId = uuidv7();
  const projectId = uuidv7();
  const otherProjectId = uuidv7();
  const base = `/v1/organizations/${organizationId}/policy-sets`;

  beforeEach(async () => {
    ({ app } = await createApp());
    directory = await mkdtemp(join(tmpdir(), 'themis-e2e-'));
  });

  afterEach(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  /** A set with one published version; its version's ID. */
  async function publishedSet(
    scope: 'organization' | 'project' | 'agent',
    reason: string,
  ): Promise<string> {
    const admin = await asMember(app, organizationId, ['admin']);
    const set = await admin
      .post(base)
      .send({
        name: reason,
        scope,
        ...(scope === 'project' ? { projectId } : {}),
      })
      .expect(201);
    const version = await admin
      .post(`${base}/${set.body.id}/versions`)
      .send(denying(reason))
      .expect(201);
    await admin
      .post(`${base}/${set.body.id}/versions/${version.body.id}/publish`)
      .expect(200);
    return version.body.id as string;
  }

  async function fetchBundle(): Promise<{ etag: string; file: string }> {
    const opa = await asPlatform(app, ['platform:read']);
    const response = await opa
      .get('/v1/bundles/aether')
      .buffer(true)
      .parse(binary)
      .expect(200)
      .expect('content-type', /application\/gzip/);
    const file = join(directory, `${uuidv7()}.tar.gz`);
    await writeFile(file, response.body as Buffer);
    return { etag: response.headers.etag as string, file };
  }

  async function decide(
    file: string,
    metadata: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const input = join(directory, `${uuidv7()}.json`);
    await writeFile(
      input,
      JSON.stringify({ tool_name: 'shell', arguments: {}, metadata }),
    );
    const { stdout } = await run(process.env.OPA_PATH ?? 'opa', [
      'eval',
      '--format',
      'json',
      '--bundle',
      file,
      '--input',
      input,
      'data.aether.aps.tool_call.decision',
    ]);
    return (
      JSON.parse(stdout) as {
        result: { expressions: { value: Record<string, unknown> }[] }[];
      }
    ).result[0].expressions[0].value;
  }

  it('is only for platform services with platform:read', async () => {
    await request(app.getHttpServer()).get('/v1/bundles/aether').expect(401);
    const member = await asMember(app, organizationId, ['owner']);
    await member.get('/v1/bundles/aether').expect(403);
  });

  it('answers 304 while nothing changed, and a new revision after a change', async () => {
    const opa = await asPlatform(app, ['platform:read']);
    const first = await fetchBundle();
    expect(first.etag).toMatch(/^"[0-9a-f]{32}"$/);
    await opa
      .get('/v1/bundles/aether')
      .set('if-none-match', first.etag)
      .expect(304);

    await publishedSet('organization', 'No shell.');
    const second = await fetchBundle();
    expect(second.etag).not.toBe(first.etag);
    await opa
      .get('/v1/bundles/aether')
      .set('if-none-match', first.etag)
      .expect(200);
  });

  it('decides with the sets that apply to each run', async () => {
    await publishedSet('organization', 'Not in this organization.');
    await publishedSet('project', 'Not in this project.');
    const pinned = await publishedSet('agent', 'Not for this agent.');
    const { file } = await fetchBundle();

    // Another organization: only the base policies.
    await expect(decide(file, { organization_id: uuidv7() })).resolves.toEqual({
      decision: 'allow',
    });
    // The organization (and another project): its organization set.
    await expect(
      decide(file, {
        organization_id: organizationId,
        project_id: otherProjectId,
      }),
    ).resolves.toMatchObject({
      decision: 'deny',
      reason: 'Not in this organization.',
    });
    // The project: both deny; the strictest decisions tie, one is chosen.
    await expect(
      decide(file, { organization_id: organizationId, project_id: projectId }),
    ).resolves.toMatchObject({ decision: 'deny' });
    // An agent version pinning the agent set, in another organization: not
    // its set.
    await expect(
      decide(file, {
        organization_id: uuidv7(),
        policy_set_version_id: pinned,
      }),
    ).resolves.toMatchObject({
      decision: 'deny',
      policy_id: 'aether:pin',
    });
  });

  it('drops an archived set’s version from its scope, but keeps it for pins', async () => {
    const pinned = await publishedSet('organization', 'No shell.');
    const admin = await asMember(app, organizationId, ['admin']);
    const sets = await admin.get(base).expect(200);
    await admin.post(`${base}/${sets.body.items[0].id}/archive`).expect(200);
    const { file } = await fetchBundle();
    await expect(
      decide(file, { organization_id: organizationId }),
    ).resolves.toEqual({ decision: 'allow' });
    await expect(
      decide(file, {
        organization_id: organizationId,
        policy_set_version_id: pinned,
      }),
    ).resolves.toMatchObject({ decision: 'deny', reason: 'No shell.' });
  });

  it('is what the platform’s OPA pulls and decides with', async () => {
    await publishedSet('organization', 'No shell.');
    await app.listen(0, '127.0.0.1');
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    const tokenFile = join(directory, 'access-token');
    await writeFile(tokenFile, await tokens.service('opa', ['platform:read']));
    const config = join(directory, 'opa.yaml');
    // As infra/opa/config.yaml, against this app.
    await writeFile(
      config,
      [
        'services:',
        '  themis:',
        `    url: http://127.0.0.1:${port}/v1`,
        '    credentials:',
        '      bearer:',
        `        token_path: ${tokenFile}`,
        'bundles:',
        '  aether:',
        '    service: themis',
        '    resource: bundles/aether',
        '    polling: { min_delay_seconds: 1, max_delay_seconds: 2 }',
      ].join('\n'),
    );
    const opaAddress = `127.0.0.1:${await freePort()}`;
    const opa = spawn(
      process.env.OPA_PATH ?? 'opa',
      ['run', '--server', `--addr=${opaAddress}`, '--config-file', config],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    try {
      // OPA logs when the bundle is loaded.
      await new Promise<void>((resolve, reject) => {
        let log = '';
        opa.stderr.on('data', (chunk: Buffer) => {
          log += chunk.toString();
          if (log.includes('Bundle loaded and activated')) {
            resolve();
          }
        });
        opa.on('exit', () => reject(new Error(`OPA stopped: ${log}`)));
        setTimeout(() => reject(new Error(`No bundle: ${log}`)), 20_000);
      });
      const answer = await fetch(
        `http://${opaAddress}/v1/data/aether/aps/tool_call/decision`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            input: {
              tool_name: 'shell',
              arguments: {},
              metadata: { organization_id: organizationId },
            },
          }),
        },
      );
      expect(await answer.json()).toMatchObject({
        result: { decision: 'deny', reason: 'No shell.' },
      });
    } finally {
      opa.kill();
    }
  });
});

/** A port nothing listens on right now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

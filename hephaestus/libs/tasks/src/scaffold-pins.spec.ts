import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceTokens } from '@hephaestus/core';

import { ArcheionScaffoldPins } from './scaffold-pins.js';
import { TaskScaffoldInvalidError } from './task.errors.js';

const ORG = '0195f2a0-0000-7000-8000-000000000001';
const KIT = '0195f2a0-0000-7000-8000-0000000000c1';
const INPUTS = 'b'.repeat(64);

class Tokens extends ServiceTokens {
  token(): Promise<string> {
    return Promise.resolve('token');
  }
  override invalidate(): void {}
}

/** A starter kit's composition: an agent it makes, and its files. */
const composition = (files: number) => ({
  nodes: [
    {
      key: '',
      parentKey: null,
      kind: 'starter-kit',
      name: 'site',
      version: '1.0.0',
      versionId: KIT,
      status: 'published',
      sha256: 'a'.repeat(64),
      parameters: { name: 'Docs', theme: 'default' },
    },
  ],
  resources: [
    {
      key: 'builder',
      origin: 'builder',
      service: 'agora',
      type: 'agent',
      request: { name: 'Docs builder', description: '' },
      dependsOn: [],
    },
  ],
  files: Array.from({ length: files }, (_, i) => ({
    path: `file-${i}.md`,
    origin: '',
    sizeBytes: 1,
    sha256: 'c'.repeat(64),
    encoding: 'utf8',
    conflicts: 'refuse',
  })),
  inputsSha256: INPUTS,
  outputSha256: 'd'.repeat(64),
});

describe('ArcheionScaffoldPins', () => {
  let server: Server;
  let url: string;
  let answer: unknown;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('pins a kit that makes resources too: only its files are a scaffold', async () => {
    answer = composition(1);
    const pins = new ArcheionScaffoldPins(url, new Tokens());
    await expect(
      pins.pin(ORG, {
        templateVersionId: KIT,
        parameters: { name: 'Docs' },
        inputsSha256: INPUTS,
      }),
    ).resolves.toEqual({
      templateVersionId: KIT,
      kind: 'starter-kit',
      name: 'site',
      version: '1.0.0',
      parameters: { name: 'Docs', theme: 'default' },
      path: null,
      inputsSha256: INPUTS,
    });
  });

  it('refuses a composition that is no longer the plan’s, or makes no files', async () => {
    answer = composition(1);
    const pins = new ArcheionScaffoldPins(url, new Tokens());
    await expect(
      pins.pin(ORG, { templateVersionId: KIT, inputsSha256: 'e'.repeat(64) }),
    ).rejects.toThrow(TaskScaffoldInvalidError);
    answer = composition(0);
    await expect(pins.pin(ORG, { templateVersionId: KIT })).rejects.toThrow(
      /makes no files/,
    );
  });
});

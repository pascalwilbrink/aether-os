import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceTokens } from '@seshat/core';

import { PageReaderError } from './page-reader.js';
import { renderPdfPages } from './pdf-pages.js';
import { PylonPageReader } from './pylon-page-reader.js';

class CountingTokens extends ServiceTokens {
  issued = 0;
  token(): Promise<string> {
    return Promise.resolve(`token-${++this.issued}`);
  }
}

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url)),
  );

describe('renderPdfPages', () => {
  it("renders a scanned PDF's pages as PNGs", async () => {
    const { pages, total } = await renderPdfPages(fixture('two-pages.pdf'), {
      maxPages: 1,
      scale: 1,
    });
    expect(total).toBe(2);
    expect(pages).toHaveLength(1);
    expect(Buffer.from(pages[0].slice(0, 8)).toString('hex')).toBe(
      '89504e470d0a1a0a',
    );
  });
});

describe('PylonPageReader', () => {
  let server: Server;
  let baseUrl: string;
  let answers: { status: number; body?: unknown }[];
  let requests: {
    url?: string;
    authorization?: string;
    purpose?: string;
    body: Record<string, unknown>;
  }[];

  beforeEach(async () => {
    answers = [];
    requests = [];
    server = createServer((req, res) => {
      let data = '';
      req.on('data', (chunk) => (data += chunk));
      req.on('end', () => {
        requests.push({
          url: req.url,
          authorization: req.headers.authorization,
          purpose: req.headers['x-aether-purpose'] as string | undefined,
          body: JSON.parse(data) as Record<string, unknown>,
        });
        const answer = answers.shift() ?? {
          status: 200,
          body: {
            provider: 'anthropic',
            model: 'claude-sonnet-5-5',
            text: `Page ${requests.length}`,
            usage: { inputTokens: 900, outputTokens: 20, costUsd: '0.003000' },
          },
        };
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(answer.body === undefined ? '' : JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  // Three pages, two read: rendering is faked, the PNG bytes are opaque.
  const reader = (tokens = new CountingTokens()) =>
    new PylonPageReader(
      {
        baseUrl,
        model: 'anthropic/claude-sonnet-5-5',
        maxPages: 2,
        scale: 2,
      },
      tokens,
      (_bytes, options) =>
        Promise.resolve({
          pages: [new Uint8Array([1]), new Uint8Array([2])].slice(
            0,
            options.maxPages,
          ),
          total: 3,
        }),
    );

  it('reads each page through Pylon, in order, and says what it left out', async () => {
    const text = await reader().read(ORG, PROJECT, new Uint8Array([0]));
    expect(text).toBe(
      'Page 1\n\nPage 2\n\n(Only the first 2 of 3 pages were read.)',
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual({
      url: `/v1/organizations/${ORG}/projects/${PROJECT}/image-texts`,
      authorization: 'Bearer token-1',
      purpose: 'knowledge',
      body: {
        provider: 'anthropic',
        model: 'claude-sonnet-5-5',
        image: { mediaType: 'image/png', data: 'AQ==' },
      },
    });
  });

  it('renews a refused token once', async () => {
    answers.push({ status: 401 });
    const tokens = new CountingTokens();
    await reader(tokens).read(ORG, PROJECT, new Uint8Array([0]));
    // The refused page is asked again (the fake gives a token per call).
    expect(requests.map((r) => r.authorization)).toEqual([
      'Bearer token-1',
      'Bearer token-2',
      'Bearer token-3',
    ]);
  });

  it('says whether trying again may help', async () => {
    answers.push({
      status: 402,
      body: { code: 'BUDGET_EXHAUSTED', detail: 'The project budget ran out.' },
    });
    await expect(
      reader().read(ORG, PROJECT, new Uint8Array([0])),
    ).rejects.toMatchObject({
      message:
        'Pylon answered 402 BUDGET_EXHAUSTED: The project budget ran out.',
      retryable: true,
    });
    answers.push({ status: 409, body: { code: 'MODEL_NOT_AVAILABLE' } });
    const refused = await reader()
      .read(ORG, PROJECT, new Uint8Array([0]))
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(PageReaderError);
    expect(refused).toMatchObject({ retryable: false });
  });

  it("fails for good when the PDF can't be rendered", async () => {
    const broken = new PylonPageReader(
      { baseUrl, model: 'openai/gpt-6.2-sol', maxPages: 2, scale: 2 },
      new CountingTokens(),
    );
    await expect(
      broken.read(ORG, PROJECT, fixture('broken.pdf')),
    ).rejects.toMatchObject({ retryable: false });
    expect(requests).toHaveLength(0);
  });
});

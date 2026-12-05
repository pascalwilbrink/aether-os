import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceUnavailableException } from '@nestjs/common';

import { ServiceTokens } from '@agora/core';

import { AgentVersionChoiceError } from './agent.errors.js';
import { HttpPolicyPinChecker } from './http-policy-pin-checker.js';

class FixedTokens extends ServiceTokens {
  issued = 0;
  invalidated = 0;
  token(): Promise<string> {
    this.issued++;
    return Promise.resolve(`token-${this.issued}`);
  }
  invalidate(): void {
    this.invalidated++;
  }
}

const orgId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const versionId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';

describe('HttpPolicyPinChecker', () => {
  let server: Server;
  let baseUrl: string;
  let answers: { status: number; body?: unknown }[];
  let requests: { url?: string; authorization?: string; body: unknown }[];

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
          body: JSON.parse(data),
        });
        const answer = answers.shift() ?? { status: 204 };
        res.writeHead(answer.status, {
          'content-type': 'application/problem+json',
        });
        res.end(answer.body === undefined ? '' : JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const checker = (tokens = new FixedTokens()) =>
    new HttpPolicyPinChecker({ baseUrl, timeoutMs: 2000 }, tokens);

  it('asks Themis with its own token', async () => {
    await checker().assertPinnable(orgId, versionId);

    expect(requests).toEqual([
      {
        url: `/v1/organizations/${orgId}/policy-pin-checks`,
        authorization: 'Bearer token-1',
        body: { policySetVersionId: versionId },
      },
    ]);
  });

  it("passes on Themis's refusal with its code", async () => {
    answers.push({
      status: 409,
      body: {
        code: 'POLICY_SET_VERSION_NOT_PINNABLE',
        detail: 'Not an agent set.',
      },
    });

    const error = await checker()
      .assertPinnable(orgId, versionId)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgentVersionChoiceError);
    expect(error).toMatchObject({
      code: 'POLICY_SET_VERSION_NOT_PINNABLE',
      message: 'Not an agent set.',
    });
  });

  it('retries once with a new token when its token is refused', async () => {
    const tokens = new FixedTokens();
    answers.push({ status: 401 });

    await checker(tokens).assertPinnable(orgId, versionId);
    expect(tokens.invalidated).toBe(1);
    expect(requests.map((r) => r.authorization)).toEqual([
      'Bearer token-1',
      'Bearer token-2',
    ]);
  });

  it('is unavailable for any other answer, or none', async () => {
    answers.push({ status: 500, body: { code: 'INTERNAL' } });
    await expect(checker().assertPinnable(orgId, versionId)).rejects.toThrow(
      ServiceUnavailableException,
    );
    answers.push({ status: 409, body: { code: 'ORGANIZATION_SUSPENDED' } });
    await expect(checker().assertPinnable(orgId, versionId)).rejects.toThrow(
      ServiceUnavailableException,
    );

    await new Promise((resolve) => server.close(resolve));
    server.listen(0);
    await expect(checker().assertPinnable(orgId, versionId)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});

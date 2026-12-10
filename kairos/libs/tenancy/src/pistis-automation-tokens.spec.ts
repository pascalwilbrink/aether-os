import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceUnavailableException } from '@nestjs/common';

import { AutomationAccessDeniedError } from './automation-tokens.js';
import { PistisAutomationTokens } from './pistis-automation-tokens.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-000000000002';
const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-000000000003';
const ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-000000000004';

const automation = {
  organizationId: ORG,
  projectId: PROJECT,
  automationId: AUTOMATION,
  serviceAccountId: ACCOUNT,
};

/** An unsigned JWT with these claims: Kairos only reads `org_id`. */
const jwt = (claims: Record<string, unknown>) =>
  [{ alg: 'none' }, claims]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.') + '.';

type Answer = { status: number; body: unknown };

/** Pistis's discovery and token endpoint on a local server. */
async function pistis(answer: () => Answer) {
  const requests: { authorization?: string; form: URLSearchParams }[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/oidc/.well-known/openid-configuration') {
        res.end(JSON.stringify({ token_endpoint: `${issuer}/token` }));
        return;
      }
      requests.push({
        authorization: req.headers.authorization,
        form: new URLSearchParams(raw),
      });
      const { status, body } = answer();
      res.statusCode = status;
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/oidc`;
  return { issuer, requests, close: () => server.close() };
}

describe('PistisAutomationTokens', () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  const tokens = (issuer: string) =>
    new PistisAutomationTokens({
      issuer,
      clientId: 'kairos',
      clientSecret: 'kairos-secret',
    });

  it('exchanges as Kairos for the automation, and caches the token', async () => {
    const token = jwt({ sub: ACCOUNT, org_id: ORG });
    const server = await pistis(() => ({
      status: 200,
      body: { access_token: token, expires_in: 300 },
    }));
    close = server.close;
    const source = tokens(server.issuer);

    expect(await source.for(automation).token()).toBe(token);
    expect(await source.for(automation).token()).toBe(token);
    expect(server.requests).toHaveLength(1);
    const [{ authorization, form }] = server.requests;
    expect(authorization).toBe(
      `Basic ${Buffer.from('kairos:kairos-secret').toString('base64')}`,
    );
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: ACCOUNT,
      subject_token_type: 'urn:aether-os:token-type:service-account',
      project_id: PROJECT,
      automation_id: AUTOMATION,
    });

    // A refused token is asked for again.
    source.for(automation).invalidate();
    await source.for(automation).token();
    expect(server.requests).toHaveLength(2);
  });

  it("refuses an account Pistis refuses, or another organization's", async () => {
    let body: Answer = {
      status: 400,
      body: { error: 'invalid_grant', error_description: 'disabled' },
    };
    const server = await pistis(() => body);
    close = server.close;
    await expect(
      tokens(server.issuer).for(automation).token(),
    ).rejects.toBeInstanceOf(AutomationAccessDeniedError);

    body = {
      status: 200,
      body: {
        access_token: jwt({ org_id: '0193a1b2-c3d4-7e5f-8a9b-0000000000ff' }),
        expires_in: 300,
      },
    };
    await expect(
      tokens(server.issuer).for(automation).token(),
    ).rejects.toBeInstanceOf(AutomationAccessDeniedError);
  });

  it("is a 503 when Pistis fails or isn't there", async () => {
    const server = await pistis(() => ({
      status: 401,
      body: { error: 'invalid_client' },
    }));
    close = server.close;
    await expect(
      tokens(server.issuer).for(automation).token(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(
      tokens('http://127.0.0.1:1/oidc').for(automation).token(),
    ).rejects.toThrow();
  });
});

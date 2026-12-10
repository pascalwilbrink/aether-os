import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ServiceUnavailableException } from '@nestjs/common';

import { ProblemException } from '@kairos/core';

import { HttpAutomationAccounts } from './http-automation-accounts.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-000000000002';
const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-000000000003';
const ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-000000000004';

interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
}

type Answer = { status: number; body?: unknown };

/** Pistis and Polis on one local server, answering as `answer` says. */
async function upstream(answer: (seen: Seen) => Answer) {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      const request = {
        method: req.method ?? '',
        url: req.url ?? '',
        authorization: req.headers.authorization,
        body: raw ? (JSON.parse(raw) as unknown) : undefined,
      };
      seen.push(request);
      const { status, body } = answer(request);
      res.writeHead(status, {
        'content-type':
          status >= 400 ? 'application/problem+json' : 'application/json',
      });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { seen, url, close: () => server.close() };
}

const serviceAccount = {
  id: ACCOUNT,
  organizationId: ORG,
  name: 'Automation: Triage',
  description: '',
  status: 'active',
  createdBy: 'user-1',
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
};

const membership = (body: Record<string, unknown>) => ({
  id: '0193a1b2-c3d4-7e5f-8a9b-000000000005',
  organizationId: ORG,
  createdAt: '2026-12-10T00:00:00.000Z',
  ...body,
});

const account = {
  organizationId: ORG,
  projectId: PROJECT,
  owner: { kind: 'automation' as const, id: AUTOMATION },
  name: 'Triage',
};

describe('HttpAutomationAccounts', () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  const accounts = (url: string) =>
    new HttpAutomationAccounts({ pistisUrl: url, polisUrl: url });

  it("makes the account and its memberships with the caller's token", async () => {
    const server = await upstream(({ url, body }) =>
      url.endsWith('/service-accounts')
        ? { status: 201, body: serviceAccount }
        : { status: 201, body: membership(body as Record<string, unknown>) },
    );
    close = server.close;

    expect(await accounts(server.url).create('caller-token', account)).toBe(
      ACCOUNT,
    );
    expect(server.seen).toEqual([
      {
        method: 'POST',
        url: `/v1/organizations/${ORG}/service-accounts`,
        authorization: 'Bearer caller-token',
        body: {
          name: 'Automation: Triage',
          description: expect.stringContaining(AUTOMATION),
        },
      },
      {
        method: 'POST',
        url: `/v1/organizations/${ORG}/memberships`,
        authorization: 'Bearer caller-token',
        body: {
          subjectType: 'service_account',
          subject: ACCOUNT,
          roles: ['member'],
        },
      },
      {
        method: 'POST',
        url: `/v1/organizations/${ORG}/projects/${PROJECT}/memberships`,
        authorization: 'Bearer caller-token',
        body: {
          subjectType: 'service_account',
          subject: ACCOUNT,
          role: 'editor',
        },
      },
    ]);
  });

  it("names a workflow's own account after the workflow", async () => {
    const server = await upstream(({ url, body }) =>
      url.endsWith('/service-accounts')
        ? { status: 201, body: serviceAccount }
        : { status: 201, body: membership(body as Record<string, unknown>) },
    );
    close = server.close;
    const workflowId = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';

    await accounts(server.url).create('caller-token', {
      ...account,
      owner: { kind: 'workflow', id: workflowId },
      name: 'Nightly triage',
    });
    expect(server.seen[0].body).toEqual({
      name: 'Workflow: Nightly triage',
      description: expect.stringContaining(`workflow ${workflowId}`),
    });
  });

  it('disables the account again when a membership is refused, and passes the refusal on', async () => {
    const server = await upstream(({ url }) =>
      url.endsWith('/service-accounts')
        ? { status: 201, body: serviceAccount }
        : url.endsWith('/disable')
          ? { status: 200, body: { ...serviceAccount, status: 'disabled' } }
          : {
              status: 403,
              body: {
                type: 'about:blank',
                title: 'Forbidden',
                status: 403,
                code: 'FORBIDDEN',
                detail: 'member:manage is needed.',
              },
            },
    );
    close = server.close;

    const error = await accounts(server.url)
      .create('caller-token', account)
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ProblemException);
    expect(error).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Polis: member:manage is needed.',
      extensions: { upstream: 'polis' },
    });
    expect(server.seen.map((seen) => seen.url)).toEqual([
      `/v1/organizations/${ORG}/service-accounts`,
      `/v1/organizations/${ORG}/memberships`,
      `/v1/organizations/${ORG}/service-accounts/${ACCOUNT}/disable`,
    ]);
  });

  it("is a 503 when Pistis fails or isn't there", async () => {
    const server = await upstream(() => ({ status: 500 }));
    close = server.close;
    await expect(
      accounts(server.url).disable('caller-token', ORG, ACCOUNT),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(
      accounts('http://127.0.0.1:1').create('caller-token', account),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

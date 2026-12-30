import { generateKeyPairSync } from 'node:crypto';

import { decodeJwt } from 'jose';

import { FcmPushSender, type PushMessage } from './push-sender.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = JSON.stringify({
  type: 'service_account',
  project_id: 'aether-test',
  client_email: 'kerykes@aether-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  token_uri: 'https://oauth2.example/token',
});

const message: PushMessage = {
  token: 'fcm-token',
  data: {
    v: '1',
    notificationId: 'n-1',
    type: 'task_failed',
    organizationId: 'o-1',
    link: '/orgs/o-1',
  },
  priority: 'high',
  ttlSeconds: 3600,
  collapseKey: 'n-1',
};

/** Google's token endpoint and FCM, answering FCM with `fcm` in turn. */
function google(...fcm: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (url: string, init?: RequestInit) => {
    calls.push({ url, init: init! });
    if (url === 'https://oauth2.example/token') {
      return Promise.resolve(
        Response.json({ access_token: `at-${calls.length}`, expires_in: 3600 }),
      );
    }
    return Promise.resolve(fcm.shift() ?? Response.json({ name: 'ok' }));
  };
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
}

const fcmError = (
  status: number,
  details: unknown[],
  headers: Record<string, string> = {},
) => Response.json({ error: { status: 'X', details } }, { status, headers });

describe('FcmPushSender', () => {
  it('signs a grant for the messaging scope, caches the token and sends a data message', async () => {
    const { calls, fetch } = google();
    const sender = new FcmPushSender({ serviceAccount: KEY, fetch });
    expect(await sender.send(message)).toEqual({ kind: 'sent' });
    expect(await sender.send(message)).toEqual({ kind: 'sent' });
    expect(calls.map((c) => c.url)).toEqual([
      'https://oauth2.example/token',
      'https://fcm.googleapis.com/v1/projects/aether-test/messages:send',
      'https://fcm.googleapis.com/v1/projects/aether-test/messages:send',
    ]);
    const grant = calls[0].init.body as URLSearchParams;
    expect(grant.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    );
    expect(decodeJwt(grant.get('assertion')!)).toMatchObject({
      iss: 'kerykes@aether-test.iam.gserviceaccount.com',
      aud: 'https://oauth2.example/token',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    });
    expect(
      (calls[1].init.headers as Record<string, string>).authorization,
    ).toBe('Bearer at-1');
    expect(JSON.parse(calls[1].init.body as string)).toEqual({
      message: {
        token: 'fcm-token',
        data: message.data,
        android: { priority: 'high', ttl: '3600s', collapse_key: 'n-1' },
      },
    });
  });

  it('tells dead tokens, retries and refusals apart', async () => {
    const { calls, fetch } = google(
      fcmError(404, [{ errorCode: 'UNREGISTERED' }]),
      fcmError(400, [{ fieldViolations: [{ field: 'message.token' }] }]),
      fcmError(429, [], { 'retry-after': '30' }),
      fcmError(503, []),
      fcmError(401, []),
      fcmError(400, [{ fieldViolations: [{ field: 'message.data' }] }]),
    );
    const sender = new FcmPushSender({
      serviceAccount: KEY,
      projectId: 'other',
      fetch,
    });
    expect(await sender.send(message)).toEqual({ kind: 'unregistered' });
    expect(await sender.send(message)).toEqual({ kind: 'unregistered' });
    expect(await sender.send(message)).toMatchObject({
      kind: 'retry',
      retryAfterMs: 30_000,
    });
    expect(await sender.send(message)).toMatchObject({ kind: 'retry' });
    // A 401: retried with a fresh token.
    expect(await sender.send(message)).toMatchObject({ kind: 'retry' });
    expect(await sender.send(message)).toMatchObject({ kind: 'rejected' });
    expect(
      calls.filter((c) => c.url === 'https://oauth2.example/token'),
    ).toHaveLength(2);
    expect(calls[1].url).toContain('/projects/other/');
  });

  it('refuses a key that is no service account', () => {
    expect(() => new FcmPushSender({ serviceAccount: 'nope' })).toThrow(
      'not JSON',
    );
    expect(() => new FcmPushSender({ serviceAccount: '{}' })).toThrow(
      'client_email',
    );
  });
});

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadOwnSecrets, parseSecrets } from './load-own-secrets.js';

/** A fake OpenBao: KV values by path, and one Kubernetes role. */
function openBao(values: Record<string, string>, role = 'polis') {
  const calls: {
    method: string;
    url: string;
    token?: string;
    body?: unknown;
  }[] = [];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status });
  const fake = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({
      method: init.method!,
      url,
      token: headers['x-vault-token'],
      body,
    });
    const path = url.replace('http://bao:8200/v1/', '');
    if (path === 'auth/kubernetes/login') {
      return body.role === role && body.jwt === 'sa-jwt'
        ? json(200, {
            auth: {
              client_token: 'k8s-token',
              lease_duration: 3600,
              renewable: true,
            },
          })
        : json(403, {});
    }
    const kv = /^secret\/data\/(.+)$/.exec(path);
    if (kv && headers['x-vault-token']) {
      const value = values[decodeURI(kv[1])];
      return value === undefined
        ? json(404, {})
        : json(200, { data: { data: { value } } });
    }
    return json(403, {});
  }) as typeof fetch;
  return { fake, calls };
}

describe('loadOwnSecrets', () => {
  it('does nothing without OPENBAO_SECRETS', async () => {
    const env: NodeJS.ProcessEnv = { PORT: '3001' };
    const { fake, calls } = openBao({});
    const loaded = await loadOwnSecrets({ env, fetch: fake });
    expect(loaded.filled).toEqual([]);
    expect(calls).toEqual([]);
    expect(env).toEqual({ PORT: '3001' });
  });

  it('fills unset variables with a token, keeping those already set', async () => {
    const env: NodeJS.ProcessEnv = {
      OPENBAO_ADDR: 'http://bao:8200/',
      OPENBAO_TOKEN: 'polis-token',
      OPENBAO_SECRETS:
        'PISTIS_CLIENT_SECRET=platform/pistis-clients/polis, API_KEY=platform/services/polis/api-key',
      API_KEY: 'set-by-hand',
    };
    const { fake, calls } = openBao({
      'platform/pistis-clients/polis': 'client-secret',
      'platform/services/polis/api-key': 'from-bao',
    });
    const loaded = await loadOwnSecrets({ env, fetch: fake });
    expect(loaded.filled).toEqual(['PISTIS_CLIENT_SECRET']);
    expect(env.PISTIS_CLIENT_SECRET).toBe('client-secret');
    expect(env.API_KEY).toBe('set-by-hand');
    expect(calls.map((c) => c.token)).toEqual(['polis-token', 'polis-token']);
  });

  it('logs in with Kubernetes auth, and fills templates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sa-'));
    const tokenFile = join(dir, 'token');
    writeFileSync(tokenFile, 'sa-jwt\n');
    const env: NodeJS.ProcessEnv = {
      OPENBAO_ADDR: 'http://bao:8200',
      OPENBAO_ROLE: 'pistis',
      OPENBAO_SECRETS:
        'CLIENT_SECRET_POLIS=platform/pistis-clients/polis,CLIENT_SECRET_KAIROS=platform/pistis-clients/kairos',
      OPENBAO_TEMPLATES: 'PISTIS_CLIENTS',
      PISTIS_CLIENTS:
        '[{"client_id":"polis","client_secret":"{CLIENT_SECRET_POLIS}"},{"client_id":"kairos","client_secret":"{CLIENT_SECRET_KAIROS}"},{"x":"{UNKNOWN}"}]',
    };
    const { fake } = openBao(
      {
        'platform/pistis-clients/polis': 'p0lis',
        'platform/pistis-clients/kairos': 'k4iros',
      },
      'pistis',
    );
    const loaded = await loadOwnSecrets({
      env,
      fetch: fake,
      tokenFile,
      renew: false,
    });
    expect(env.OPENBAO_TOKEN).toBe('k8s-token');
    expect(JSON.parse(env.PISTIS_CLIENTS!)).toEqual([
      { client_id: 'polis', client_secret: 'p0lis' },
      { client_id: 'kairos', client_secret: 'k4iros' },
      { x: '{UNKNOWN}' },
    ]);
    loaded.stop();
  });

  it('logs in with only a role, for a service that reads OPENBAO_TOKEN itself', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sa-'));
    const tokenFile = join(dir, 'token');
    writeFileSync(tokenFile, 'sa-jwt');
    const env: NodeJS.ProcessEnv = {
      OPENBAO_ADDR: 'http://bao:8200',
      OPENBAO_ROLE: 'polis',
    };
    const { fake } = openBao({});
    const loaded = await loadOwnSecrets({ env, fetch: fake, tokenFile });
    expect(env.OPENBAO_TOKEN).toBe('k8s-token');
    loaded.stop();
  });

  it('fails naming the variable and path, never a value', async () => {
    const env: NodeJS.ProcessEnv = {
      OPENBAO_ADDR: 'http://bao:8200',
      OPENBAO_TOKEN: 't',
      OPENBAO_SECRETS: 'DB_PASSWORD=platform/services/polis/missing',
    };
    const { fake } = openBao({});
    await expect(loadOwnSecrets({ env, fetch: fake })).rejects.toThrow(
      'DB_PASSWORD: OpenBao answered 404 reading platform/services/polis/missing',
    );
    await expect(
      loadOwnSecrets({
        env: { OPENBAO_SECRETS: 'A=b', OPENBAO_TOKEN: 't' },
        fetch: fake,
      }),
    ).rejects.toThrow('OPENBAO_ADDR is not');
    await expect(
      loadOwnSecrets({
        env: { OPENBAO_SECRETS: 'A=b', OPENBAO_ADDR: 'http://bao:8200' },
        fetch: fake,
      }),
    ).rejects.toThrow('neither OPENBAO_TOKEN nor OPENBAO_ROLE');
  });

  it('refuses a malformed list', () => {
    expect(() => parseSecrets('lower=x')).toThrow("isn't NAME=path");
    expect(() => parseSecrets('A=')).toThrow("isn't NAME=path");
    expect(parseSecrets(' A=x/y ,, B=z ')).toEqual([
      { name: 'A', path: 'x/y' },
      { name: 'B', path: 'z' },
    ]);
  });
});

import { zEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://aether:aether@localhost:5432/pistis',
  RABBITMQ_URL: 'amqp://aether:aether@localhost:5672',
  POLIS_URL: 'http://localhost:3001',
};

describe('zEnv', () => {
  it('has development defaults', () => {
    const env = zEnv.parse(base);

    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3003,
      PASSWORD_SCRYPT_COST: 17,
      PISTIS_ISSUER: 'http://localhost:3003/oidc',
      ACCESS_TOKEN_TTL_SECONDS: 600,
    });
    // Iris, Atlas, Keramos and the Android app; Hephaestus, Proxenos, Kairos, Kerykes, Agora, Seshat, Loculus, Pylon, Ergon, Episteme, Themis, Kriterion, Archeion, Synaxis, Echo and OPA as platform services; operators.
    expect(env.PISTIS_CLIENTS.map((client) => client.client_id)).toEqual([
      'iris',
      'atlas',
      'keramos',
      'aether-android',
      'hephaestus',
      'proxenos',
      'kairos',
      'kerykes',
      'agora',
      'seshat',
      'loculus',
      'pylon',
      'ergon',
      'episteme',
      'polis',
      'themis',
      'kriterion',
      'archeion',
      'synaxis',
      'initium',
      'mnemon',
      'echo',
      'opa',
      'operator',
    ]);
    expect(env.PISTIS_SIGNING_KEYS).toBeUndefined();
  });

  it('lets Iris sign in on its port', () => {
    const iris = zEnv
      .parse(base)
      .PISTIS_CLIENTS.find((client) => client.client_id === 'iris');

    expect(iris?.redirect_uris).toEqual([
      'http://localhost:3010/auth/callback',
    ]);
    expect(iris?.post_logout_redirect_uris).toEqual(['http://localhost:3010/']);
  });

  it('lets Atlas sign in on its port', () => {
    const atlas = zEnv
      .parse(base)
      .PISTIS_CLIENTS.find((client) => client.client_id === 'atlas');

    expect(atlas).toMatchObject({
      redirect_uris: ['http://localhost:3012/auth/callback'],
      post_logout_redirect_uris: ['http://localhost:3012/'],
      token_endpoint_auth_method: 'none',
    });
  });

  it('parses keys and clients from JSON', () => {
    const env = zEnv.parse({
      ...base,
      PISTIS_SIGNING_KEYS: JSON.stringify({ keys: [{ kty: 'EC', kid: 'k1' }] }),
      PISTIS_COOKIE_KEYS: `${'a'.repeat(32)}, ${'b'.repeat(32)}`,
      PISTIS_CLIENTS: JSON.stringify([
        {
          client_id: 'cli',
          grant_types: ['authorization_code'],
          token_endpoint_auth_method: 'none',
        },
        {
          client_id: 'seshat',
          client_secret: 'a-secret-of-sixteen-or-more',
          grant_types: ['client_credentials'],
          token_endpoint_auth_method: 'client_secret_basic',
          platform_permissions: ['platform:read', 'model:invoke'],
        },
      ]),
    });

    expect(env.PISTIS_CLIENTS[1].platform_permissions).toEqual([
      'platform:read',
      'model:invoke',
    ]);
    expect(env.PISTIS_COOKIE_KEYS).toHaveLength(2);
    expect(env.PISTIS_CLIENTS[0]).toMatchObject({
      client_id: 'cli',
      redirect_uris: [],
    });
  });

  it('has no root account unless enabled, and needs its password then', () => {
    expect(zEnv.parse(base)).toMatchObject({
      ROOT_ACCOUNT_ENABLED: false,
      ROOT_ACCOUNT_LOGIN: 'root',
    });
    expect(
      zEnv.safeParse({ ...base, ROOT_ACCOUNT_ENABLED: 'true' }).error?.issues,
    ).toEqual([
      expect.objectContaining({
        path: ['ROOT_ACCOUNT_PASSWORD'],
        message: 'is required with ROOT_ACCOUNT_ENABLED=true',
      }),
    ]);
    expect(
      zEnv.parse({
        ...base,
        ROOT_ACCOUNT_ENABLED: 'true',
        ROOT_ACCOUNT_PASSWORD: 'a long root password',
      }).ROOT_ACCOUNT_ENABLED,
    ).toBe(true);
  });

  it('logs emails by default, and needs an SMTP server to send them', () => {
    expect(zEnv.parse(base).EMAIL_DRIVER).toBe('log');
    expect(
      zEnv.safeParse({ ...base, EMAIL_DRIVER: 'smtp' }).error?.issues,
    ).toEqual([
      expect.objectContaining({
        path: ['SMTP_URL'],
        message: 'is required with EMAIL_DRIVER=smtp',
      }),
    ]);
    expect(
      zEnv.parse({
        ...base,
        EMAIL_DRIVER: 'smtp',
        SMTP_URL: 'smtps://user:secret@smtp.example.com:465',
      }).SMTP_URL,
    ).toBe('smtps://user:secret@smtp.example.com:465');
    expect(
      zEnv.safeParse({
        ...base,
        EMAIL_DRIVER: 'smtp',
        SMTP_URL: 'https://smtp.example.com',
      }).success,
    ).toBe(false);
  });

  it('requires keys and clients in production', () => {
    const result = zEnv.safeParse({ ...base, NODE_ENV: 'production' });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual([
      'MFA_ENCRYPTION_KEYS',
      'PISTIS_CLIENTS',
      'PISTIS_COOKIE_KEYS',
      'PISTIS_SIGNING_KEYS',
    ]);
  });

  it("takes second factors' keys of 32 bytes only", () => {
    const key = Buffer.alloc(32, 1).toString('base64');
    expect(
      zEnv.parse({ ...base, MFA_ENCRYPTION_KEYS: ` ${key}, ${key}` })
        .MFA_ENCRYPTION_KEYS,
    ).toEqual([key, key]);
    expect(
      zEnv.safeParse({
        ...base,
        MFA_ENCRYPTION_KEYS: Buffer.alloc(16).toString('base64'),
      }).success,
    ).toBe(false);
  });

  it('keeps access tokens short-lived', () => {
    expect(
      zEnv.safeParse({ ...base, ACCESS_TOKEN_TTL_SECONDS: '3600' }).success,
    ).toBe(false);
  });

  it('parses upstream providers', () => {
    const env = zEnv.parse({
      ...base,
      PISTIS_UPSTREAM_PROVIDERS: JSON.stringify([
        {
          id: 'entra:contoso',
          name: 'Contoso',
          issuer: 'https://login.example.com/v2.0',
          clientId: 'c1',
        },
      ]),
    });
    expect(env.PISTIS_UPSTREAM_PROVIDERS).toEqual([
      {
        id: 'entra:contoso',
        name: 'Contoso',
        issuer: 'https://login.example.com/v2.0',
        clientId: 'c1',
        scopes: 'openid email profile',
        secondFactor: 'provider',
        mfaAcrValues: [
          'http://schemas.openid.net/pape/policies/2007/06/multi-factor',
          'http://schemas.openid.net/pape/policies/2007/06/multi-factor-physical',
        ],
      },
    ]);
    expect(zEnv.parse(base).PISTIS_UPSTREAM_PROVIDERS).toEqual([]);
  });

  it('rejects reserved, duplicate and (in production) insecure providers', () => {
    const provider = {
      id: 'google',
      name: 'Google',
      issuer: 'http://idp.local',
      clientId: 'c',
    };
    const parse = (providers: object[], env: object = {}) =>
      zEnv.safeParse({
        ...base,
        ...env,
        PISTIS_UPSTREAM_PROVIDERS: JSON.stringify(providers),
      }).success;

    expect(parse([provider])).toBe(true);
    expect(parse([{ ...provider, id: 'password' }])).toBe(false);
    expect(parse([{ ...provider, id: 'Google' }])).toBe(false);
    expect(parse([provider, provider])).toBe(false);
    expect(
      zEnv
        .safeParse({
          ...base,
          NODE_ENV: 'production',
          PISTIS_SIGNING_KEYS: JSON.stringify({ keys: [{ kty: 'EC' }] }),
          PISTIS_COOKIE_KEYS: 'a'.repeat(32),
          PISTIS_CLIENTS: '[]',
          MFA_ENCRYPTION_KEYS: Buffer.alloc(32, 7).toString('base64'),
          PISTIS_UPSTREAM_PROVIDERS: JSON.stringify([provider]),
        })
        .error?.issues.map((issue) => issue.path.join('.')),
    ).toEqual(['PISTIS_UPSTREAM_PROVIDERS.0.issuer']);
  });
});

import { zEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://aether:aether@localhost:5432/themis',
  RABBITMQ_URL: 'amqp://aether:aether@localhost:5672',
  PISTIS_ISSUER: 'http://localhost:3003/oidc',
  POLIS_URL: 'http://localhost:3001',
  PISTIS_CLIENT_SECRET: 'themis-dev-secret',
};

describe('zEnv', () => {
  it('takes the defaults', () => {
    const env = zEnv.parse(base);
    expect(env.PORT).toBe(3016);
    expect(env.OUTBOX_RELAY_INTERVAL_MS).toBe(1000);
    expect(env.PISTIS_CLIENT_ID).toBe('themis');
    expect(env.OPA_PATH).toBe('opa');
  });

  it('needs a Postgres database', () => {
    expect(
      zEnv.safeParse({ ...base, DATABASE_URL: 'mysql://localhost/themis' })
        .success,
    ).toBe(false);
  });
});

import { zEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://aether:aether@localhost:5432/kairos',
  RABBITMQ_URL: 'amqp://aether:aether@localhost:5672',
  PISTIS_ISSUER: 'http://localhost:3003/oidc',
  PISTIS_CLIENT_SECRET: 'kairos-dev-secret',
  PISTIS_URL: 'http://localhost:3003',
  POLIS_URL: 'http://localhost:3001',
  ERGON_URL: 'http://localhost:3013',
};

describe('Kairos env', () => {
  it('has defaults for the rest', () => {
    expect(zEnv.parse(base)).toMatchObject({
      PORT: 3005,
      PISTIS_CLIENT_ID: 'kairos',
      OUTBOX_RELAY_INTERVAL_MS: 1000,
    });
  });

  it('needs its database, RabbitMQ, Pistis (its issuer and API), Polis and Ergon', () => {
    const result = zEnv.safeParse({});
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual([
      'DATABASE_URL',
      'ERGON_URL',
      'PISTIS_CLIENT_SECRET',
      'PISTIS_ISSUER',
      'PISTIS_URL',
      'POLIS_URL',
      'RABBITMQ_URL',
    ]);
  });
});

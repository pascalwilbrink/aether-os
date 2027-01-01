import { zEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://aether:aether@localhost:5432/hephaestus',
  POLIS_URL: 'http://localhost:3001',
  RABBITMQ_URL: 'amqp://aether:aether@localhost:5672',
  PISTIS_ISSUER: 'http://localhost:3003/oidc',
  PISTIS_CLIENT_SECRET: 'hephaestus-dev-secret',
  PYLON_URL: 'http://localhost:3011',
};

describe('zEnv', () => {
  it('defaults the port, environment, relay interval and runner', () => {
    expect(zEnv.parse(valid)).toEqual({
      ...valid,
      NODE_ENV: 'development',
      PORT: 3002,
      OUTBOX_RELAY_INTERVAL_MS: 1000,
      PISTIS_CLIENT_ID: 'hephaestus',
      // No runner unless a runtime is configured.
      AGENT_RUNTIME: 'none',
      RUNNER_POLL_INTERVAL_MS: 1000,
      RUNNER_MAX_EXECUTIONS: 4,
      RUNNER_MAX_TASKS_PER_ORGANIZATION: 10,
      RUNNER_MAX_TASKS_PER_PROJECT: 5,
      RUNNER_PROVISIONING_TIMEOUT_MS: 600_000,
      RUNNER_RUN_TIMEOUT_MS: 3_600_000,
      RUNNER_HEARTBEAT_INTERVAL_MS: 15_000,
      RUNNER_HEARTBEAT_TIMEOUT_MS: 120_000,
      RUNNER_STOP_GRACE_MS: 30_000,
      RUNNER_MAX_INFRASTRUCTURE_FAILURES: 3,
      RUNNER_RETRY_BACKOFF_MS: 10_000,
      REVIEW_MAX_ROUNDS: 3,
      VERIFICATION_MAX_ROUNDS: 3,
      SESSION_IDLE_TIMEOUT_MS: 30 * 60_000,
      SESSION_RUN_TIMEOUT_MS: 10 * 60_000,
      SESSION_REAPER_INTERVAL_MS: 60_000,
      EXECUTION_EVENTS_RETENTION_DAYS: 90,
      EXECUTION_EVENTS_PRUNE_INTERVAL_MS: 3_600_000,
      OPENBAO_KV_MOUNT: 'secret',
      SANDBOX_DRIVER: 'none',
      SANDBOX_IMAGE: 'node:22-slim',
      SANDBOX_IMAGES: [],
      SANDBOX_MAX_MEMORY_MB: 8192,
      SANDBOX_MAX_WORKSPACE_MB: 8192,
      SANDBOX_USER: '1000:1000',
      SANDBOX_CPUS: 1,
      SANDBOX_MEMORY_MB: 2048,
      SANDBOX_PIDS_LIMIT: 256,
      SANDBOX_WORKSPACE_MB: 1024,
      DOCKER_SANDBOXES_URL: 'https://public-api.docker.com',
      DOCKER_SANDBOXES_MAX_LIFETIME_S: 21600,
      ROUTINES_API_URL: 'https://api.anthropic.com',
      ROUTINES_BRANCH_POLL_MS: 30000,
      ROUTINES_MAX_STARTS_PER_HOUR: 30,
      SANDBOX_ALLOWED_HOSTS: expect.arrayContaining([
        'registry.npmjs.org',
        'pypi.org',
      ]),
      TOOL_SERVER_ALLOW_PRIVATE: false,
      TOOL_SERVER_TRUSTED_ORIGINS: [],
      TOOL_CALL_TIMEOUT_MS: 60_000,
      // No policy checks unless a driver is configured.
      POLICY_DRIVER: 'none',
      OPA_TIMEOUT_MS: 5000,
      POLICY_MAX_DENIED_TOOL_CALLS: 5,
      TASK_FILE_MAX_BYTES: 25 * 1024 * 1024,
      WORKSPACE_SNAPSHOT_MAX_BYTES: 100 * 1024 * 1024,
      SANDBOX_PROXY_IMAGE: 'node:22-alpine',
      SANDBOX_EGRESS_NETWORK: 'bridge',
      // Rate limits: the routes' own, a default per caller.
      RATE_LIMITS: {},
      RATE_LIMIT_DEFAULT: 1200,
      TRUST_PROXY: 'loopback, linklocal, uniquelocal',
    });
    // The package registries, as a list.
    expect(zEnv.parse(valid).SANDBOX_ALLOWED_HOSTS).toContain(
      'registry.npmjs.org',
    );
    expect(
      zEnv.parse({ ...valid, SANDBOX_ALLOWED_HOSTS: ' a.test, *.B.test ,' })
        .SANDBOX_ALLOWED_HOSTS,
    ).toEqual(['a.test', '*.b.test']);
    expect(
      zEnv.parse({
        ...valid,
        TOOL_SERVER_TRUSTED_ORIGINS: ' https://Seshat.example.com/ ,',
      }).TOOL_SERVER_TRUSTED_ORIGINS,
    ).toEqual(['https://seshat.example.com']);
    expect(zEnv.safeParse({ ...valid, AGENT_RUNTIME: 'other' }).success).toBe(
      false,
    );
  });

  it('runs the Mastra runtime without OpenBao (keys are Pylon’s)', () => {
    expect(
      zEnv.parse({ ...valid, AGENT_RUNTIME: 'mastra' }).AGENT_RUNTIME,
    ).toBe('mastra');
  });

  it('never runs sandboxes as root', () => {
    for (const user of ['0', '0:0', 'root', '1000:0x', '']) {
      expect(zEnv.safeParse({ ...valid, SANDBOX_USER: user }).success).toBe(
        false,
      );
    }
    expect(zEnv.parse({ ...valid, SANDBOX_USER: '1001' }).SANDBOX_USER).toBe(
      '1001',
    );
  });

  it("requires Pistis and Hephaestus's client secret at Pistis", () => {
    expect(zEnv.safeParse({ ...valid, PISTIS_ISSUER: undefined }).success).toBe(
      false,
    );
    expect(
      zEnv.safeParse({ ...valid, PISTIS_CLIENT_SECRET: 'short' }).success,
    ).toBe(false);
  });

  it('requires Postgres, Polis and RabbitMQ URLs', () => {
    expect(zEnv.safeParse({}).success).toBe(false);
    expect(zEnv.safeParse({ ...valid, POLIS_URL: 'ftp://polis' }).success).toBe(
      false,
    );
    expect(zEnv.safeParse({ ...valid, RABBITMQ_URL: 'http://h' }).success).toBe(
      false,
    );
  });

  it('requires Pylon', () => {
    expect(zEnv.safeParse({ ...valid, PYLON_URL: undefined }).success).toBe(
      false,
    );
  });
});

import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv } from '@aether-os/krepis';

/** Synaxis's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3021),
  /** Synaxis's own Postgres database: meetings and their settings. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Synaxis's events go out to it, Polis's arrive from it. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off. */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(600),
  /** Polis's API: organizations, projects, persons, departments and teams (with Synaxis's own token). */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /** Synaxis's own client at Pistis (client credentials, `platform:read`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('synaxis'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  /** How often each instance reads new meeting changes for its streams (ms); 0 turns the poller off (tests). */
  MEETING_STREAM_POLL_MS: z.coerce.number().int().nonnegative().default(500),
  /** How long a meeting's changes are kept for its stream, in hours. */
  MEETING_CHANGES_RETENTION_HOURS: z.coerce
    .number()
    .int()
    .positive()
    .default(24),
});

export type Env = z.infer<typeof zEnv>;

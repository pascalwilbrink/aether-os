import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv, zExportEnv } from '@aether-os/krepis';

/** Mnemon's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3019),
  /** Mnemon's own Postgres database: the audit entries. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: every service's events arrive from it. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off (Mnemon publishes none). */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /** Loculus, where its part of an organization's export is kept (docs/export.md). */
  ...zExportEnv.shape,
  /**
   * Mnemon's own client at Pistis (client credentials, `files:manage`):
   * its part of an organization's export kept in Loculus. Without a
   * secret, the part fails `files-not-configured`.
   */
  PISTIS_CLIENT_ID: z.string().min(1).default('mnemon'),
  PISTIS_CLIENT_SECRET: z.string().min(16).optional(),
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(600),
  /** How long entries are kept (`../docs/audit.md`, Retention). */
  AUDIT_RETENTION_DAYS: z.coerce.number().int().positive().default(400),
  /** How often entries past their retention are deleted; 0 turns it off (tests call `prune`). */
  AUDIT_PRUNE_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .default(6 * 60 * 60 * 1000),
});

export type Env = z.infer<typeof zEnv>;

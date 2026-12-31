import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv, zExportEnv } from '@aether-os/krepis';

/** Themis's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3016),
  /** Themis's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Themis's events go out through the outbox. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off. */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /** Loculus, where its part of an organization's export is kept (docs/export.md). */
  ...zExportEnv.shape,
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute on routes without a limit of their own; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(1200),
  /**
   * Polis's API: whether an organization is suspended or a project
   * archived, asked before a write (with Themis's own token).
   */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /** Themis's own client in Pistis (client credentials, `platform:read`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('themis'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  /**
   * The `opa` binary that checks versions and builds the bundle: the same
   * version as the platform's OPA (CLAUDE.md, Decisions).
   */
  OPA_PATH: z.string().min(1).default('opa'),
  /** How long one `opa` command may run before it's stopped. */
  OPA_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
});

export type Env = z.infer<typeof zEnv>;

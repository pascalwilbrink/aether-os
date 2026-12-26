import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv } from '@aether-os/krepis';

/** Archeion's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3020),
  /** Archeion's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Archeion's events go out through the outbox. */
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
  /** Requests per caller and minute on routes without a limit of their own; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(1200),
  /**
   * Polis's API: whether an organization is suspended, asked before the
   * catalog changes (with Archeion's own token).
   */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /**
   * Loculus's API: every version's package is kept there as one of the
   * organization's own files (`files:manage`). Without it, creating a
   * version and downloading a package are a 503.
   */
  LOCULUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Archeion's own client in Pistis (client credentials: `platform:read`
   * for Polis, `files:manage` for Loculus).
   */
  PISTIS_CLIENT_ID: z.string().min(1).default('archeion'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  /**
   * The shared catalog's packages (`../docs/archeion.md`, The shared
   * catalog), loaded when Archeion starts: a directory of package
   * directories, relative to the working directory. Unset, the examples
   * Archeion ships with (`examples/`); `none` loads nothing.
   */
  SHARED_CATALOG_DIR: z.string().min(1).optional(),
});

export type Env = z.infer<typeof zEnv>;

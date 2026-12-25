import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv } from '@aether-os/krepis';

/** Episteme's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3014),
  /** Episteme's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Episteme's events go out through the outbox. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off. */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /**
   * How often reviews coming due and resources expiring are looked for
   * (`KnowledgeSchedulesService`); 0 turns it off.
   */
  KNOWLEDGE_SCHEDULE_POLL_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .default(60_000),
  /**
   * Loculus's API, where attachments are kept as the organization's own
   * files (Episteme's token with `files:manage`); without it attaching a
   * file is a 503.
   */
  LOCULUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** How often files no attachment refers to are deleted in Loculus; 0 turns it off. */
  KNOWLEDGE_FILE_SWEEP_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .default(60_000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute on routes without a limit of their own; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(1200),
  /** Polis's API: organizations, departments, teams and projects (with Episteme's own token). */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /** Episteme's own client at Pistis (client credentials, `platform:read`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('episteme'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
});

export type Env = z.infer<typeof zEnv>;

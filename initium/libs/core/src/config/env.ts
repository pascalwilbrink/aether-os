import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv, zExportEnv } from '@aether-os/krepis';

/** Initium's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3015),
  /** Initium's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Initium's events go out through the outbox. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off. */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /** Loculus, where its part of an organization's export is kept (docs/export.md). */
  ...zExportEnv.shape,
  /**
   * Initium's own client at Pistis (client credentials, `files:manage`):
   * its part of an organization's export kept in Loculus. Without a
   * secret, the part fails `files-not-configured`.
   */
  PISTIS_CLIENT_ID: z.string().min(1).default('initium'),
  PISTIS_CLIENT_SECRET: z.string().min(16).optional(),
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute on routes without a limit of their own; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(1200),
  /** Polis's API, called with the person's own token. */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /** Pylon's API (model keys), called with the person's own token. */
  PYLON_URL: z.url({ protocol: /^https?$/ }),
  /** Kairos's API (a new project's automation), called with the person's own token. */
  KAIROS_URL: z.url({ protocol: /^https?$/ }),
  /**
   * Plan applications' owners (Archeion's provisioning plans, Agora's agents,
   * Hephaestus's setup tasks and task templates, Proxenos's repository links,
   * Ergon's work templates), called with the
   * person's own token; without one, applying a plan is `503` there.
   */
  ARCHEION_URL: z.url({ protocol: /^https?$/ }).optional(),
  AGORA_URL: z.url({ protocol: /^https?$/ }).optional(),
  HEPHAESTUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  PROXENOS_URL: z.url({ protocol: /^https?$/ }).optional(),
  ERGON_URL: z.url({ protocol: /^https?$/ }).optional(),
  THEMIS_URL: z.url({ protocol: /^https?$/ }).optional(),
  EPISTEME_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Pistis's API (not its issuer): the service account a plan's setup task
   * runs as, made with the person's token; without it, applying a kit that
   * writes files during onboarding is `503`.
   */
  PISTIS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Per call to Polis, Pylon, Kairos or a plan's owners. */
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

export type Env = z.infer<typeof zEnv>;

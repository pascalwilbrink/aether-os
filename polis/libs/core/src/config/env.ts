import { z } from 'zod';

import { zAuthEnv, zErasureLedgerEnv, zRateLimitEnv } from '@aether-os/krepis';

/** Polis's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  /** Polis's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ, where the outbox relay publishes Polis's events. */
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
  /**
   * The erasure ledger (`../docs/backups.md`, Deletions): organizations'
   * and projects' deletions written to the backup bucket's `erasures/`, for
   * a restore. Faber sets it with backups; without `ERASURE_LEDGER_BUCKET`
   * there's none.
   */
  ...zErasureLedgerEnv.shape,
  /** How often pending invitations past their time are marked expired; 0 turns it off. */
  INVITATION_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(0).default(60_000),
  /**
   * Deleting organizations (docs/deletion.md): the grace period in days,
   * the services Polis waits for to purge one (comma-separated), and how
   * often due deletions are looked for (0 turns it off).
   */
  ORGANIZATION_DELETION_GRACE_DAYS: z.coerce.number().int().min(0).default(30),
  ORGANIZATION_PURGING_SERVICES: z
    .string()
    .default(
      'agora,archeion,episteme,ergon,hephaestus,initium,kairos,kerykes,kriterion,loculus,mnemon,pistis,proxenos,pylon,seshat,synaxis,themis',
    )
    .transform((text) =>
      text
        .split(',')
        .map((service) => service.trim())
        .filter(Boolean),
    ),
  ORGANIZATION_DELETION_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .default(60_000),
  /**
   * Exporting organizations (docs/export.md): the services Polis waits for
   * besides its own part (comma-separated; every service but Polis by default),
   * how long it waits, how long a ready export is kept, and how often the poller runs (0: never).
   */
  ORGANIZATION_EXPORTING_SERVICES: z
    .string()
    .default(
      'agora,archeion,episteme,ergon,hephaestus,initium,kairos,kerykes,kriterion,loculus,mnemon,pistis,proxenos,pylon,seshat,synaxis,themis',
    )
    .transform((text) =>
      text
        .split(',')
        .map((service) => service.trim())
        .filter((service) => service && service !== 'polis'),
    ),
  ORGANIZATION_EXPORT_TIMEOUT_HOURS: z.coerce.number().positive().default(24),
  ORGANIZATION_EXPORT_RETENTION_DAYS: z.coerce.number().positive().default(7),
  ORGANIZATION_EXPORT_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(0)
    .default(10_000),
  /** Loculus, where export parts are kept as the organization's files; without it exports fail. */
  LOCULUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Polis's own client at Pistis (client credentials, `files:manage`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('polis'),
  PISTIS_CLIENT_SECRET: z.string().min(16).optional(),
  /** Requests per caller and minute on routes without a limit of their own; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(1200),
});

export type Env = z.infer<typeof zEnv>;

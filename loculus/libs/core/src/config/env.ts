import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv } from '@aether-os/krepis';

const MIB = 1024 * 1024;

/** Loculus's environment, validated at startup; see `.env.example`. */
export const zEnv = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3007),
    /** Loculus's own Postgres database: the files' metadata. */
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /**
     * RabbitMQ: Polis's access changes come in (revoked and changed
     * memberships), so tokens issued before them are refused.
     */
    RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
    /** How often the outbox relay runs (Loculus publishes nothing yet); 0 turns it off. */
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
     * Polis's API: whether an organization is suspended or a project
     * archived, asked before an upload (with Loculus's own token).
     */
    POLIS_URL: z.url({ protocol: /^https?$/ }),
    /** Loculus's own client in Pistis (client credentials, `platform:read`). */
    PISTIS_CLIENT_ID: z.string().min(1).default('loculus'),
    PISTIS_CLIENT_SECRET: z.string().min(16),
    /**
     * The S3 API Loculus itself calls (checking and deleting objects); leave
     * out for AWS S3 (the region's endpoint).
     */
    S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    /**
     * The S3 API clients reach with signed URLs (signatures include the
     * host); `S3_ENDPOINT` by default.
     */
    S3_PUBLIC_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    /** The one bucket for Aether-os's files. */
    S3_BUCKET: z.string().min(3).max(63).default('loculus'),
    /** Leave both out to use the SDK's default credentials (an IAM role). */
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** `true` for most S3-compatible stores (RustFS, MinIO): `<endpoint>/<bucket>/<key>`. */
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
    /** Create the bucket at startup if it's missing (local development). */
    S3_CREATE_BUCKET: z.stringbool().default(false),
    /** The largest file Loculus accepts. */
    FILE_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(100 * MIB),
    /**
     * The largest organization file (platform services' own, `files:manage`):
     * export parts, whose zips of file bytes are at most 2 GiB.
     */
    ORGANIZATION_FILE_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(3 * 1024 * MIB),
    /** How long an upload URL works. */
    UPLOAD_URL_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(7 * 24 * 3600)
      .default(900),
    /** How long a download URL works. */
    DOWNLOAD_URL_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(10)
      .max(7 * 24 * 3600)
      .default(300),
    /**
     * How long a file may stay pending (declared, never completed) before
     * it's deleted, with whatever was uploaded for it.
     */
    PENDING_FILE_TTL_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(30 * 24)
      .default(24),
    /** How often pending files past it are looked for; 0: never (tests call `sweep`). */
    PENDING_FILE_SWEEP_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(0)
      .default(15 * 60 * 1000),
  })
  .refine((env) => !env.S3_ACCESS_KEY_ID === !env.S3_SECRET_ACCESS_KEY, {
    message: 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY go together',
    path: ['S3_SECRET_ACCESS_KEY'],
  });

export type Env = z.infer<typeof zEnv>;

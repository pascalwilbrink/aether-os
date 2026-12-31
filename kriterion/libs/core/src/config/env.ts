import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv, zExportEnv } from '@aether-os/krepis';

/** Kriterion's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3018),
  /** Kriterion's own Postgres database. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Kriterion's events go out through the outbox. */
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
   * Polis's API: whether an organization is suspended, asked before an
   * evaluator changes (with Kriterion's own token).
   */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /** Kriterion's own client in Pistis (client credentials, `platform:read`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('kriterion'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  /**
   * Pylon, the model gateway: every judge's model call goes through its
   * pass-through with the caller's task token (CLAUDE.md, Decisions).
   */
  PYLON_URL: z.url({ protocol: /^https?$/ }),
  /**
   * Hephaestus's API: tasks' briefs for suite versions made from tasks
   * (with Kriterion's own token); without it those are refused (503).
   */
  HEPHAESTUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** How long one judge's model call may take (Pylon retries inside it). */
  JUDGE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(120_000),
  /**
   * How often running evaluations' cost is asked of Pylon (their
   * `costUsd`, and cancelling one at its `maxCostUsd`); 0: never (tests).
   */
  EVALUATION_COST_INTERVAL_MS: z.coerce.number().int().min(0).default(60_000),
  // Agent outcomes (docs/outcomes.md): how long they're kept, and how often
  // older ones are deleted (0: never, as in tests).
  OUTCOME_RETENTION_DAYS: z.coerce.number().int().positive().default(400),
  OUTCOME_PRUNE_INTERVAL_MS: z.coerce.number().int().min(0).default(3_600_000),
  // How often agents' latest versions are checked for regressions against
  // the version before (docs/outcomes.md; 0: never, as in tests).
  // How often finished tasks' cost is read from Pylon for their outcomes
  // (0: never, as in tests), and how long after a task finished.
  OUTCOME_COST_INTERVAL_MS: z.coerce.number().int().min(0).default(60_000),
  OUTCOME_COST_SETTLE_MS: z.coerce.number().int().min(0).default(60_000),
  REGRESSION_CHECK_INTERVAL_MS: z.coerce.number().int().min(0).default(900_000),
  // How often outcomes are searched for skill signals: opportunities and
  // struggling skill versions (docs/skill-evolution.md; 0: never, as in tests).
  SIGNAL_CHECK_INTERVAL_MS: z.coerce.number().int().min(0).default(3_600_000),
});

export type Env = z.infer<typeof zEnv>;

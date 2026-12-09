import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Kriterion's rate limits (`../docs/api.md`, Rate limiting), on judgements (each a model call) and evaluations (each up to 100 tasks): each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Judging a criterion: Hephaestus asks with the task's token. */
  judge: [
    { name: 'judgements', limit: 120, windowSeconds: 60, per: 'principal' },
    {
      name: 'judgements.organization',
      limit: 600,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
  /** Starting an evaluation: up to 100 tasks each. */
  evaluate: [
    {
      name: 'evaluations.create',
      limit: 10,
      windowSeconds: 3600,
      per: 'principal',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

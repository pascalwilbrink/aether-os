import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Kriterion's rate limits (`../docs/api.md`, Rate limiting), on judgements (each a model call): each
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
} satisfies Record<string, RateLimitRule[]>;

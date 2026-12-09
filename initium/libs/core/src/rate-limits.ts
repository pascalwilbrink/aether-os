import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Initium's rate limits (`../docs/api.md`, Rate limiting), on starting onboardings: each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Starting an onboarding: anyone signed in may. */
  onboardingsCreate: [
    {
      name: 'onboardings.create',
      limit: 10,
      windowSeconds: 3600,
      per: 'principal',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

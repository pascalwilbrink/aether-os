import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Polis's rate limits (`../docs/api.md`, Rate limiting), on creating organizations: each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Creating an organization: anyone signed in may, so it's kept low. */
  organizationsCreate: [
    {
      name: 'organizations.create',
      limit: 10,
      windowSeconds: 3600,
      per: 'principal',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

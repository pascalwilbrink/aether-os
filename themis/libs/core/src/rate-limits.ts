import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Themis's rate limits (`../docs/api.md`, Rate limiting), on what runs OPA's checks: each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Checking and publishing a policy set's version: `opa check` and tests. */
  versionChecks: [
    {
      name: 'policies.check',
      limit: 30,
      windowSeconds: 60,
      per: 'principal',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

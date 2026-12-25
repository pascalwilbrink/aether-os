import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Archeion's rate limits (`../docs/api.md`, Rate limiting), on writing
 * packages (up to 10 MiB each, checked and stored in Loculus): each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Creating or replacing a version's package, or checking one. */
  packages: [
    { name: 'packages', limit: 60, windowSeconds: 60, per: 'principal' },
    {
      name: 'packages.organization',
      limit: 300,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

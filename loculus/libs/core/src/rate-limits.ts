import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Loculus's rate limits (`../docs/api.md`, Rate limiting), on declaring files (each a signed upload): each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Declaring a file to upload. */
  filesCreate: [
    { name: 'files.create', limit: 300, windowSeconds: 60, per: 'principal' },
    {
      name: 'files.create.organization',
      limit: 3000,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

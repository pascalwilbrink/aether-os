import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Seshat's rate limits (`../docs/api.md`, Rate limiting), on searching (each search embeds its query through Pylon): each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Searching a project's or a department's knowledge. */
  search: [
    {
      name: 'knowledge.search',
      limit: 120,
      windowSeconds: 60,
      per: 'principal',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

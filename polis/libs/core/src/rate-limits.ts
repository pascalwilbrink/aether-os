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
  /**
   * Exporting an organization (docs/export.md): everything it keeps, so a
   * few a day per organization (`ORGANIZATION_EXPORTS_PER_DAY` sets it).
   */
  organizationsExport: [
    {
      name: 'organizations.export',
      limit: 3,
      windowSeconds: 86_400,
      per: 'organization',
    },
  ],
} satisfies Record<string, RateLimitRule[]>;

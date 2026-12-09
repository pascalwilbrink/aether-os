import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Pylon's rate limits (`../docs/api.md`, Rate limiting), on the model calls: each
 * changeable by name with `RATE_LIMITS`. Routes without one have the
 * default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /**
   * A provider's API passed through: every model call of tasks and
   * sessions. A task tree's agents share its service account, so the
   * caller's limit is generous and the organization's caps them all.
   */
  modelCalls: [
    { name: 'models.call', limit: 1200, windowSeconds: 60, per: 'principal' },
    {
      name: 'models.call.organization',
      limit: 6000,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
  /** Embeddings (Seshat's own, with its platform token, aren't limited). */
  embeddings: [
    { name: 'embeddings', limit: 600, windowSeconds: 60, per: 'principal' },
  ],
} satisfies Record<string, RateLimitRule[]>;

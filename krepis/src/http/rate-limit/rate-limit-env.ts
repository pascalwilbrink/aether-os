import { z } from 'zod';

import {
  parseRateLimitSettings,
  type RateLimitSetting,
} from './rate-limit-rule.js';

/**
 * The environment variables of a service with `RateLimitModule`; spread
 * into its env schema (`...zRateLimitEnv.shape`).
 */
export const zRateLimitEnv = z.object({
  /**
   * Changes the service's rules by name: `tasks.create=30/60,default=off`
   * (`parseRateLimitSettings`). Empty keeps the service's own.
   */
  RATE_LIMITS: z
    .string()
    .default('')
    .transform((value, ctx): Record<string, RateLimitSetting> => {
      try {
        return parseRateLimitSettings(value);
      } catch (error) {
        ctx.addIssue({ code: 'custom', message: (error as Error).message });
        return z.NEVER;
      }
    }),
  /**
   * Which proxies' `X-Forwarded-For` the service believes, for a client's
   * address: Express's `trust proxy` (a hop count, `true`, `false`, or
   * comma-separated addresses, subnets and `loopback`, `linklocal`,
   * `uniquelocal`). By default proxies on private networks, as behind a
   * cluster's ingress.
   */
  TRUST_PROXY: z
    .string()
    .default('loopback, linklocal, uniquelocal')
    .transform((value): boolean | number | string => {
      const trimmed = value.trim();
      if (trimmed === 'true' || trimmed === 'false') {
        return trimmed === 'true';
      }
      return /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
    }),
});

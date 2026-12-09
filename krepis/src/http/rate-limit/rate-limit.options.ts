import type { RateLimitRule, RateLimitSetting } from './rate-limit-rule.js';

export const RATE_LIMIT_OPTIONS = Symbol('RATE_LIMIT_OPTIONS');

export interface RateLimitOptions {
  /**
   * Where counts live: `postgres` (the service's own database, shared by
   * its instances; needs the `rate_limit_windows` table) or `memory` (per
   * process).
   */
  store: 'postgres' | 'memory';
  /**
   * The limit on routes without `@RateLimit`, per caller (per address
   * without a token); none when left out.
   */
  default?: { limit: number; windowSeconds: number };
  /**
   * Rules changed or turned off by name (`default` for the default), from
   * `RATE_LIMITS` (`parseRateLimitSettings`).
   */
  overrides?: Record<string, RateLimitSetting>;
  /**
   * Express's `trust proxy`, so a client's address comes from the proxies
   * in front of the service (`TRUST_PROXY`); left as Express has it when
   * absent.
   */
  trustProxy?: boolean | number | string;
  /** How often ended windows are deleted (60 s); 0 turns the timer off. */
  pruneIntervalMs?: number;
}

export interface ResolvedRateLimitOptions {
  default: RateLimitRule | null;
  overrides: Record<string, RateLimitSetting>;
}

export function resolveRateLimitOptions(
  options: RateLimitOptions,
): ResolvedRateLimitOptions {
  return {
    default: options.default
      ? { name: 'default', per: 'principal', ...options.default }
      : null,
    overrides: options.overrides ?? {},
  };
}

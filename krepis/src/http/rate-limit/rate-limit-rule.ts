import { SetMetadata } from '@nestjs/common';

/** Whom a rule counts for (`../docs/api.md`, Rate limiting). */
export type RateLimitScope = 'principal' | 'organization' | 'address';

/**
 * A limit on a route: at most `limit` requests per `windowSeconds`, counted
 * per caller (`principal`: the token's `sub`), per organization (the token's
 * organization) or per client address. Without a token, `principal` and
 * `organization` count per address. With `failuresOnly`, only requests the
 * handler refuses with a `4xx` count (wrong signatures, wrong passwords):
 * past the limit, the address is refused before the handler runs, so what
 * legitimate callers do never counts.
 */
export interface RateLimitRule {
  /** Names the rule in keys, overrides (`RATE_LIMITS`) and logs: `tasks.create`. */
  name: string;
  limit: number;
  windowSeconds: number;
  per: RateLimitScope;
  failuresOnly?: boolean;
}

/** A rule's limit and window, or `'off'`, as `RATE_LIMITS` and `forRoot` set them. */
export type RateLimitSetting = { limit: number; windowSeconds: number } | 'off';

export const RATE_LIMIT_RULES = 'aether:rate-limit-rules';
export const SKIP_RATE_LIMIT = 'aether:skip-rate-limit';

/**
 * Limits a route (or every route of a controller) with these rules, instead
 * of the service's default. Several rules all apply (per caller and per
 * organization); the first refusing one answers `429 RATE_LIMITED`.
 */
export const RateLimit = (...rules: RateLimitRule[]) =>
  SetMetadata(RATE_LIMIT_RULES, rules);

/** Leaves a route out of every limit, the default included. */
export const SkipRateLimit = () => SetMetadata(SKIP_RATE_LIMIT, true);

/**
 * Parses `RATE_LIMITS`: comma-separated `<rule>=<limit>/<seconds>` or
 * `<rule>=off` (`default` names the service's default), e.g.
 * `tasks.create=30/60,default=off`.
 */
export function parseRateLimitSettings(
  text: string,
): Record<string, RateLimitSetting> {
  const settings: Record<string, RateLimitSetting> = {};
  for (const entry of text.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    const match = /^([a-z0-9][a-z0-9._-]*)=(?:(off)|(\d+)\/(\d+))$/i.exec(
      trimmed,
    );
    if (!match) {
      throw new Error(
        `"${trimmed}" isn't <rule>=<limit>/<seconds> or <rule>=off`,
      );
    }
    const [, name, off, limit, seconds] = match;
    if (off) {
      settings[name] = 'off';
      continue;
    }
    if (Number(limit) < 1 || Number(seconds) < 1) {
      throw new Error(`"${trimmed}" needs a limit and window of at least 1`);
    }
    settings[name] = { limit: Number(limit), windowSeconds: Number(seconds) };
  }
  return settings;
}

import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { catchError, from, mergeMap, type Observable } from 'rxjs';

import { currentPrincipal } from '../../auth/request-context.js';
import type { Principal } from '../../auth/principal.js';
import { RateLimitedException, type RateLimitResult } from '../rate-limiter.js';
import {
  RATE_LIMIT_RULES,
  SKIP_RATE_LIMIT,
  type RateLimitRule,
} from './rate-limit-rule.js';
import { RateLimitStore } from './rate-limit-store.js';
import {
  RATE_LIMIT_OPTIONS,
  type ResolvedRateLimitOptions,
} from './rate-limit.options.js';

interface Counted {
  rule: RateLimitRule;
  key: string;
}

/**
 * Applies the route's rules (`@RateLimit`), or the service's default, to
 * every HTTP request, after the guards (so the caller is known) and before
 * validation and the handler. Platform services' own tokens are never
 * limited: they're Aether-os itself. A refusal is `429 RATE_LIMITED` with
 * `Retry-After`.
 */
@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RateLimitInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly store: RateLimitStore,
    @Inject(RATE_LIMIT_OPTIONS)
    private readonly options: ResolvedRateLimitOptions,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT, targets)) {
      return next.handle();
    }
    const principal = currentPrincipal();
    if (principal && isPlatformService(principal)) {
      return next.handle();
    }
    const rules = this.rulesFor(
      this.reflector.getAllAndOverride<RateLimitRule[] | undefined>(
        RATE_LIMIT_RULES,
        targets,
      ),
    );
    if (rules.length === 0) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<{ ip?: string }>();
    const counted = rules.map((rule) => ({
      rule,
      key: `${rule.name}:${keyOf(rule, principal, request.ip)}`,
    }));
    const always = counted.filter(({ rule }) => !rule.failuresOnly);
    const onFailure = counted.filter(({ rule }) => rule.failuresOnly);

    return from(this.admit(always, onFailure)).pipe(
      mergeMap(() => {
        if (onFailure.length === 0) {
          return next.handle();
        }
        return next.handle().pipe(
          catchError((error: unknown) =>
            from(this.countFailure(error, onFailure)).pipe(
              mergeMap(() => {
                throw error;
              }),
            ),
          ),
        );
      }),
    );
  }

  /**
   * Looks at every rule first and counts only a request all of them allow,
   * so a caller past their own limit doesn't use up their organization's.
   */
  private async admit(always: Counted[], onFailure: Counted[]): Promise<void> {
    const all = [...always, ...onFailure];
    // One counting rule: counting is looking (one query).
    if (all.length > 1 || onFailure.length > 0) {
      this.refuseIfLimited(
        await Promise.all(all.map((c) => this.store.peek(this.countOf(c)))),
        all,
      );
    }
    this.refuseIfLimited(
      await Promise.all(always.map((c) => this.store.take(this.countOf(c)))),
      always,
    );
  }

  private rulesFor(rules: RateLimitRule[] | undefined): RateLimitRule[] {
    const chosen =
      rules ?? (this.options.default ? [this.options.default] : []);
    const applied: RateLimitRule[] = [];
    for (const rule of chosen) {
      const setting = this.options.overrides[rule.name];
      if (setting === 'off') {
        continue;
      }
      applied.push(setting ? { ...rule, ...setting } : rule);
    }
    return applied;
  }

  private countOf({ rule, key }: Counted) {
    return { key, limit: rule.limit, windowMs: rule.windowSeconds * 1000 };
  }

  private refuseIfLimited(results: RateLimitResult[], counted: Counted[]) {
    let wait = 0;
    let refusedBy: string | undefined;
    results.forEach((result, index) => {
      if (!result.allowed && result.retryAfterSeconds > wait) {
        wait = result.retryAfterSeconds;
        refusedBy = counted[index].rule.name;
      }
    });
    if (refusedBy) {
      this.logger.warn(`Rate limit ${refusedBy} refused a request`);
      throw new RateLimitedException(wait);
    }
  }

  /** Counts a `4xx` the handler answered for each `failuresOnly` rule. */
  private async countFailure(error: unknown, counted: Counted[]) {
    const status = error instanceof HttpException ? error.getStatus() : 0;
    if (status >= 400 && status < 500) {
      await Promise.all(counted.map((c) => this.store.take(this.countOf(c))));
    }
  }
}

function isPlatformService(principal: Principal): boolean {
  return principal.subType === 'service' && principal.organizationId === null;
}

function keyOf(
  rule: RateLimitRule,
  principal: Principal | undefined,
  address: string | undefined,
): string {
  if (principal && rule.per === 'principal') {
    return `principal:${principal.sub}`;
  }
  if (principal?.organizationId && rule.per === 'organization') {
    return `organization:${principal.organizationId}`;
  }
  if (principal && rule.per === 'organization') {
    return `principal:${principal.sub}`;
  }
  return `address:${address ?? 'unknown'}`;
}

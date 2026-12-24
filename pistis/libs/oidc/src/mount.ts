import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Express, NextFunction, Request, Response } from 'express';

import { configureHttpApp, type Env } from '@pistis/core';

import { clientAddress } from './interactions.controller.js';
import { OIDC_PATH, OidcProviderService } from './oidc-provider.service.js';
import { RateLimits } from './rate-limits.js';

type Handler = (req: Request, res: Response, next: NextFunction) => void;

/**
 * Pistis's HTTP setup: Krepis's conventions (with the sign-in, setup and
 * account pages and `/.well-known/jwks.json` kept outside `/v1`), the
 * proxies it trusts for
 * clients' addresses (`TRUST_PROXY`), the token endpoint's rate limit
 * (`RateLimits`) and oidc-provider mounted at `/oidc`. Call it before
 * `init()`: the provider is created when the app initializes, so the
 * handler is looked up on the first request.
 */
export function configurePistisApp<T extends INestApplication>(app: T): T {
  configureHttpApp(app, {
    unversionedPaths: [
      'interaction/{*path}',
      'setup',
      'setup/{*path}',
      'account/{*path}',
      '.well-known/jwks.json',
    ],
  });

  (app.getHttpAdapter().getInstance() as Express).set(
    'trust proxy',
    app.get(ConfigService<Env, true>).get('TRUST_PROXY', { infer: true }),
  );

  // Before oidc-provider: a refused request never reaches it. The answer is
  // shaped like the token endpoint's own errors (RFC 6749).
  let limits: RateLimits | undefined;
  app.use(
    `${OIDC_PATH}/token`,
    (req: Request, res: Response, next: NextFunction) => {
      const rateLimits: RateLimits = limits ?? app.get(RateLimits);
      limits = rateLimits;
      rateLimits.tokenRequest(clientAddress(req)).then((result) => {
        if (result.allowed) {
          next();
          return;
        }
        refuse(res, result.retryAfterSeconds);
      }, next);
    },
  );

  let handler: Handler | undefined;
  app.use(OIDC_PATH, (req: Request, res: Response, next: NextFunction) => {
    handler ??= app.get(OidcProviderService).provider.callback() as Handler;
    handler(req, res, next);
  });

  return app;
}

/** The token endpoint's refusal, shaped like its own errors (RFC 6749). */
function refuse(res: Response, retryAfterSeconds: number): void {
  res
    .status(429)
    .set('Retry-After', String(retryAfterSeconds))
    .set('Cache-Control', 'no-store')
    .json({
      error: 'temporarily_unavailable',
      error_description: 'Too many token requests. Try again later.',
    });
}

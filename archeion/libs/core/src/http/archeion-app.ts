import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { configureHttpApp } from '@aether-os/krepis';

/**
 * Express's JSON limit, raised above a package's 10 MiB (sent as base64,
 * a third larger, with its envelope), so a package just over it gets
 * `PACKAGE_INVALID` rather than a 413 before validation.
 */
export const JSON_BODY_LIMIT = '16mb';

/** Krepis's HTTP conventions, and the body limit packages need. */
export function configureArcheionApp<T extends INestApplication>(app: T): T {
  (app as unknown as NestExpressApplication).useBodyParser('json', {
    limit: JSON_BODY_LIMIT,
  });
  configureHttpApp(app);
  return app;
}

import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { configureHttpApp } from '@aether-os/krepis';

/**
 * Express's JSON limit, raised above the judgements' 512 KiB of subjects
 * (twenty of up to 64 KiB each, and their envelope), so a request just over
 * it gets the judgement's own 400 rather than a 413 before validation.
 */
export const JSON_BODY_LIMIT = '2mb';

/** Krepis's HTTP conventions, and the body limit judgements need. */
export function configureKriterionApp<T extends INestApplication>(app: T): T {
  (app as unknown as NestExpressApplication).useBodyParser('json', {
    limit: JSON_BODY_LIMIT,
  });
  configureHttpApp(app);
  return app;
}

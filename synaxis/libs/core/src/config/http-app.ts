import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { configureHttpApp } from '@aether-os/krepis';

/**
 * Krepis's HTTP conventions, and LiveKit's webhooks read as text
 * (`application/webhook+json`): their signature is over the bytes sent.
 */
export function configureSynaxisApp<T extends INestApplication>(app: T): T {
  configureHttpApp(app);
  (app as unknown as NestExpressApplication).useBodyParser('text', {
    type: 'application/webhook+json',
    limit: '256kb',
  });
  return app;
}

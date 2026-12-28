import { Global, Module } from '@nestjs/common';

import { SynaxisEvents } from './synaxis-events.service.js';

/** Provides `SynaxisEvents`; needs Krepis's `EventsModule` in the app. */
@Global()
@Module({ providers: [SynaxisEvents], exports: [SynaxisEvents] })
export class SynaxisEventsModule {}

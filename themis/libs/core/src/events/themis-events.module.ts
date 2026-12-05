import { Global, Module } from '@nestjs/common';

import { ThemisEvents } from './themis-events.service.js';

/** Provides `ThemisEvents`; needs Krepis's `EventsModule` in the app. */
@Global()
@Module({ providers: [ThemisEvents], exports: [ThemisEvents] })
export class ThemisEventsModule {}

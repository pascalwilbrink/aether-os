import { Global, Module } from '@nestjs/common';

import { InitiumEvents } from './initium-events.service.js';

/** Provides `InitiumEvents`; needs Krepis's `EventsModule` in the app. */
@Global()
@Module({ providers: [InitiumEvents], exports: [InitiumEvents] })
export class InitiumEventsModule {}

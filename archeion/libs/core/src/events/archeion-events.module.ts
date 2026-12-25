import { Global, Module } from '@nestjs/common';

import { ArcheionEvents } from './archeion-events.service.js';

/** Provides `ArcheionEvents`; needs Krepis's `EventsModule` in the app. */
@Global()
@Module({ providers: [ArcheionEvents], exports: [ArcheionEvents] })
export class ArcheionEventsModule {}

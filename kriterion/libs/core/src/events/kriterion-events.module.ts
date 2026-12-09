import { Global, Module } from '@nestjs/common';

import { KriterionEvents } from './kriterion-events.service.js';

/** Provides `KriterionEvents`; needs Krepis's `EventsModule` in the app. */
@Global()
@Module({ providers: [KriterionEvents], exports: [KriterionEvents] })
export class KriterionEventsModule {}

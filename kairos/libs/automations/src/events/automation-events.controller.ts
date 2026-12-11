import { Controller, Get } from '@nestjs/common';

import { Authenticated, ZodSerializerDto, type ApiTypes } from '@kairos/core';

import { AutomationEventList } from '../dto/automation.dto.js';
import { CATALOGUE } from './catalogue.js';

/**
 * The platform's events automations can fire on, with their fields
 * (docs/automations.md, The platform's events): the same for everyone.
 */
@Controller('automation-events')
export class AutomationEventsController {
  @Get()
  @Authenticated()
  @ZodSerializerDto(AutomationEventList)
  list(): ApiTypes.AutomationEventList {
    return {
      items: CATALOGUE.map((entry) => ({
        event: entry.event,
        service: entry.service,
        summary: entry.summary,
        fields: Object.entries(entry.fields).map(([name, spec]) => ({
          name,
          description: spec.description,
        })),
      })),
    };
  }
}

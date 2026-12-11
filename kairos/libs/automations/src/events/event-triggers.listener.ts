import { Injectable } from '@nestjs/common';

import { OnDomainEvent, type DomainEvent } from '@kairos/core';

import { AutomationRunsService } from '../automation-runs.service.js';
import type { StoredEventTrigger } from '../automation.entity.js';
import { AutomationsService } from '../automations.service.js';
import { WorkflowRunsService } from '../workflows/workflow-runs.service.js';
import {
  CATALOGUE,
  catalogueFieldsOf,
  type CatalogueEntry,
} from './catalogue.js';
import { matchesEvent } from './event-triggers.js';

/**
 * Fires event triggers (docs/automations.md, The platform's events): for
 * each of the catalogue's events, in the inbox's transaction, every active
 * automation of the event's organization on that event that `matchesEvent`
 * gets a run (`AutomationRunsService.fireEvent`). First, workflow runs
 * waiting for the event go on (`WorkflowRunsService.onEvent`), so a run the
 * event starts doesn't take the same event for one of its own steps.
 */
@Injectable()
export class EventTriggersListener {
  constructor(
    private readonly automations: AutomationsService,
    private readonly runs: AutomationRunsService,
    private readonly workflowRuns: WorkflowRunsService,
  ) {}

  async handle(
    entry: CatalogueEntry,
    event: DomainEvent<unknown>,
  ): Promise<void> {
    const organizationId = event.organizationId;
    if (!organizationId) return;
    const fields = catalogueFieldsOf(entry, event.payload);
    await this.workflowRuns.onEvent(entry, event, fields);
    const automations = await this.automations.activeForEvent(
      organizationId,
      entry.event,
    );
    if (automations.length === 0) return;
    for (const automation of automations) {
      const matched = matchesEvent(
        {
          id: automation.id,
          projectId: automation.projectId,
          trigger: automation.trigger as StoredEventTrigger,
          serviceAccountId: automation.action.serviceAccountId,
        },
        entry,
        event,
        fields,
      );
      if (matched) {
        await this.runs.fireEvent(
          automation,
          { eventId: event.eventId, name: entry.event },
          fields,
          matched.linkId,
        );
      }
    }
  }
}

// One handler per catalogue event (`on <event>`), so each knows its entry.
for (const entry of CATALOGUE) {
  const name = `on ${entry.event}`;
  Object.defineProperty(EventTriggersListener.prototype, name, {
    value: function (
      this: EventTriggersListener,
      event: DomainEvent<unknown>,
    ): Promise<void> {
      return this.handle(entry, event);
    },
    writable: true,
    configurable: true,
  });
  OnDomainEvent(entry.event)(
    EventTriggersListener.prototype,
    name,
    Object.getOwnPropertyDescriptor(EventTriggersListener.prototype, name)!,
  );
}

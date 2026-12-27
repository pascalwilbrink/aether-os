import { Injectable, Logger } from '@nestjs/common';

import {
  OnDomainEvent,
  type DomainEvent,
  type PolisEvents,
} from '@hephaestus/core';

import { TasksService } from './tasks.service.js';

/**
 * An organization asked to be deleted (`docs/deletion.md`) stops its work:
 * every unfinished task is cancelled, as a person cancelling it would (the
 * runner stops its execution), in the event's transaction. Cancelling the
 * deletion doesn't bring them back; new ones are refused meanwhile, as in a
 * suspended organization (`OrganizationsService`).
 */
@Injectable()
export class OrganizationDeletionTasks {
  private readonly logger = new Logger(OrganizationDeletionTasks.name);

  constructor(private readonly tasks: TasksService) {}

  @OnDomainEvent('polis.organization.deletion-requested')
  async onDeletionRequested(
    event: DomainEvent<PolisEvents.OrganizationDeletionRequested>,
  ): Promise<void> {
    const organizationId = event.payload.organizationId;
    const unfinished = await this.tasks.unfinished(organizationId);
    let cancelled = 0;
    for (const task of unfinished) {
      // One under a task cancelled just before is cancelled already.
      const { status } = await this.tasks.cancel(
        organizationId,
        task.projectId,
        task.id,
      );
      if (status === 'cancelled') cancelled += 1;
    }
    if (cancelled > 0) {
      this.logger.log(
        `Cancelled ${cancelled} tasks of organization ${organizationId}: it's being deleted`,
      );
    }
  }
}

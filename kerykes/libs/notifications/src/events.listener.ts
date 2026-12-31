import { Injectable } from '@nestjs/common';

import {
  OnDomainEvent,
  type DomainEvent,
  type PolisEvents,
} from '@kerykes/core';

import { InvitationEmailsService } from './invitation-emails.service.js';
import { NotificationsService } from './notifications.service.js';

/**
 * The events that need people (docs/notifications.md, Notifications), into
 * notifications, in the inbox's transaction: a failure (Polis or Pistis
 * unreachable) rolls it back and the event is retried.
 */
@Injectable()
export class EventsListener {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly invitationEmails: InvitationEmailsService,
  ) {}

  @OnDomainEvent('hephaestus.task.awaiting-review')
  @OnDomainEvent('hephaestus.task.failed')
  @OnDomainEvent('hephaestus.task.succeeded')
  @OnDomainEvent('hephaestus.task.paused')
  @OnDomainEvent('hephaestus.council-plan.proposed')
  async onHephaestusEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('hephaestus', event);
  }

  @OnDomainEvent('pylon.budget.threshold-reached')
  async onPylonEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('pylon', event);
  }

  @OnDomainEvent('ergon.work-assignment.changed')
  @OnDomainEvent('ergon.work-item.status-changed')
  async onErgonEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('ergon', event);
  }

  @OnDomainEvent('kairos.workflow-run.approval-requested')
  async onKairosEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('kairos', event);
  }

  @OnDomainEvent('episteme.knowledge-resource.review-due')
  @OnDomainEvent('episteme.knowledge-resource.expired')
  @OnDomainEvent('episteme.knowledge-version.indexing-failed')
  async onEpistemeEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('episteme', event);
  }

  @OnDomainEvent('initium.plan-application.stopped')
  async onInitiumEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('initium', event);
  }

  @OnDomainEvent('archeion.catalog-share.offered')
  async onArcheionEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('archeion', event);
  }

  @OnDomainEvent('kriterion.agent-version.regression-detected')
  async onKriterionEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('kriterion', event);
  }

  @OnDomainEvent('agora.skill-candidate.evaluated')
  @OnDomainEvent('agora.skill-signal.declined')
  async onAgoraEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('agora', event);
  }

  @OnDomainEvent('synaxis.bot.failed')
  async onSynaxisEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('synaxis', event);
  }

  @OnDomainEvent('polis.membership.granted')
  @OnDomainEvent('polis.project-membership.granted')
  @OnDomainEvent('polis.person-invitation.accepted')
  @OnDomainEvent('polis.person-invitation.expired')
  @OnDomainEvent('polis.person-account.deleted')
  @OnDomainEvent('polis.organization.deletion-requested')
  @OnDomainEvent('polis.organization-export.ready')
  @OnDomainEvent('polis.organization-export.failed')
  async onPolisEvent(event: DomainEvent<unknown>): Promise<void> {
    await this.notifications.notify('polis', event);
  }

  /** The invited person's email (`InvitationEmailsService`). */
  @OnDomainEvent('polis.person-invitation.created')
  async onInvitationCreated(
    event: DomainEvent<
      PolisEvents.PolisEventPayloads['person-invitation.created']
    >,
  ): Promise<void> {
    await this.invitationEmails.record(event);
  }
}

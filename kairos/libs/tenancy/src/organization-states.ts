import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type PolisEvents,
} from '@kairos/core';

import { OrganizationStateEntity } from './organization-state.entity.js';

type Status = OrganizationStateEntity['status'];

/**
 * SQL for "the automation's organization isn't on hold": neither suspended
 * nor being deleted (`docs/deletion.md`), for queries with the table's
 * alias `alias`.
 */
export const organizationActiveSql = (alias: string) =>
  `NOT EXISTS (SELECT 1 FROM organization_states os WHERE os.id = ${alias}.organization_id AND os.status <> 'active')`;

/**
 * Organizations' status as Polis's events tell it (`organization_states`):
 * suspended or being deleted, their automations fire nothing, until they're
 * reactivated or their deletion cancelled.
 */
@Injectable()
export class OrganizationStates {
  constructor(
    @InjectRepository(OrganizationStateEntity)
    private readonly states: Repository<OrganizationStateEntity>,
  ) {}

  @OnDomainEvent('polis.organization.suspended')
  onSuspended(
    event: DomainEvent<PolisEvents.OrganizationSuspended>,
  ): Promise<void> {
    return this.apply(event, 'suspended');
  }

  @OnDomainEvent('polis.organization.reactivated')
  onReactivated(
    event: DomainEvent<PolisEvents.OrganizationReactivated>,
  ): Promise<void> {
    return this.apply(event, 'active');
  }

  @OnDomainEvent('polis.organization.deletion-requested')
  onDeletionRequested(
    event: DomainEvent<PolisEvents.OrganizationDeletionRequested>,
  ): Promise<void> {
    return this.apply(event, 'deleting');
  }

  @OnDomainEvent('polis.organization.deletion-cancelled')
  onDeletionCancelled(
    event: DomainEvent<PolisEvents.OrganizationDeletionCancelled>,
  ): Promise<void> {
    return this.apply(event, 'active');
  }

  /** Whether the organization's automations may fire. */
  async isActive(organizationId: string): Promise<boolean> {
    const state = await this.states.findOneBy({ id: organizationId });
    return !state || state.status === 'active';
  }

  /**
   * Stores the status unless the stored one is as new or newer, so events
   * that arrive late or twice never move it backwards.
   */
  @Transactional()
  async apply(
    event: DomainEvent<{ organizationId: string }>,
    status: Status,
  ): Promise<void> {
    await this.states.query(
      `INSERT INTO organization_states (id, status, version, synced_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE
         SET status = EXCLUDED.status, version = EXCLUDED.version, synced_at = EXCLUDED.synced_at
         WHERE organization_states.version < EXCLUDED.version`,
      [event.payload.organizationId, status, event.aggregateVersion],
    );
  }
}

import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, type Repository } from 'typeorm';

import {
  AccessControl,
  assertIfMatch,
  OnDomainEvent,
  PolisEvents,
  TENANT_PURGE_COMPLETED,
  TenantPurger,
  Transactional,
  EVENT_RECEIVED,
  type ReceivedEvent,
  type TenantPurgeCompletedPayload,
} from '@polis/core';

import type { DeleteOrganizationRequest } from './dto/delete-organization.request.js';
import type { OrganizationDeletionResponse } from './dto/organization-deletion.response.js';
import type { OrganizationResponse } from './dto/organization.response.js';
import { OrganizationPurgeEntity } from './organization-purge.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import {
  ConfirmationMismatchError,
  OrganizationDeletedError,
  OrganizationSuspendedError,
} from './organization.errors.js';
import { OrganizationMapper } from './organization.mapper.js';

export const ORGANIZATION_DELETION_OPTIONS = Symbol(
  'ORGANIZATION_DELETION_OPTIONS',
);

export interface OrganizationDeletionOptions {
  /** Days between asking and the deletion for good. */
  graceDays: number;
  /** The services that purge an organization's data; Polis waits for each. */
  purgingServices: readonly string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deleting an organization (docs/deletion.md): an owner asks, it's
 * `deleting` (refusing writes) for the grace period and can be brought back,
 * then `deleted` with `organization.deleted`; every service purges its data
 * and says so (`tenant-purge.completed`), and once all have, Polis purges
 * its own rows and keeps a tombstone: the ID, the slug, when and by whom.
 */
@Injectable()
export class OrganizationDeletionService {
  private readonly logger = new Logger(OrganizationDeletionService.name);

  constructor(
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    @InjectRepository(OrganizationPurgeEntity)
    private readonly purges: Repository<OrganizationPurgeEntity>,
    private readonly mapper: OrganizationMapper,
    private readonly events: PolisEvents,
    private readonly access: AccessControl,
    private readonly purger: TenantPurger,
    @Inject(ORGANIZATION_DELETION_OPTIONS)
    private readonly options: OrganizationDeletionOptions,
  ) {}

  /**
   * Starts the grace period: owners (`org:delete`) who are people, typing
   * the slug; idempotent while `deleting`. A suspended organization is the
   * platform operator's to deal with.
   */
  @Transactional()
  async request(
    id: string,
    dto: DeleteOrganizationRequest,
    now = new Date(),
  ): Promise<OrganizationResponse> {
    const caller = this.access.principal();
    if (caller.subType !== 'user') {
      throw new ForbiddenException('Only people delete organizations');
    }
    const entity = await this.load(id);
    assertIfMatch(entity.version, `Organization ${id}`);
    if (entity.status === 'deleted') throw new OrganizationDeletedError(id);
    if (dto.confirmSlug !== entity.slug) throw new ConfirmationMismatchError();
    if (entity.status === 'deleting') return this.mapper.toResponse(entity);
    if (entity.status === 'suspended') {
      throw new OrganizationSuspendedError(id);
    }
    entity.status = 'deleting';
    entity.deletionRequestedAt = now;
    entity.deletionRequestedBy = caller.sub;
    entity.deleteAfter = new Date(
      now.getTime() + this.options.graceDays * DAY_MS,
    );
    await this.save(entity, now);
    await this.events.emit({
      eventType: 'organization.deletion-requested',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.id,
      payload: {
        organizationId: entity.id,
        deleteAfter: entity.deleteAfter.toISOString(),
      },
    });
    return this.mapper.toResponse(entity);
  }

  /** Back to `active` during the grace period; refused once it's deleted. */
  @Transactional()
  async cancel(id: string, now = new Date()): Promise<OrganizationResponse> {
    const entity = await this.load(id);
    assertIfMatch(entity.version, `Organization ${id}`);
    if (entity.status === 'deleted') throw new OrganizationDeletedError(id);
    if (entity.status !== 'deleting') return this.mapper.toResponse(entity);
    entity.status = 'active';
    entity.deletionRequestedAt = null;
    entity.deletionRequestedBy = null;
    entity.deleteAfter = null;
    await this.save(entity, now);
    await this.events.emit({
      eventType: 'organization.deletion-cancelled',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.id,
      payload: { organizationId: entity.id, reason: null },
    });
    return this.mapper.toResponse(entity);
  }

  async deletion(id: string): Promise<OrganizationDeletionResponse> {
    const entity = await this.organizations.findOneBy({ id });
    if (
      !entity ||
      entity.deletionRequestedAt === null ||
      entity.deletionRequestedBy === null ||
      entity.deleteAfter === null
    ) {
      throw new NotFoundException(`No deletion of organization ${id}`);
    }
    const reported = new Map(
      (await this.purges.findBy({ organizationId: id })).map((row) => [
        row.service,
        row,
      ]),
    );
    const services = [
      ...new Set([...this.options.purgingServices, ...reported.keys()]),
    ].sort();
    return {
      organizationId: entity.id,
      status: entity.status,
      requestedAt: entity.deletionRequestedAt.toISOString(),
      requestedBy: entity.deletionRequestedBy,
      deleteAfter: entity.deleteAfter.toISOString(),
      deletedAt: entity.deletedAt?.toISOString() ?? null,
      purgedAt: entity.purgedAt?.toISOString() ?? null,
      services: services.map((service) => ({
        service,
        purgedAt: reported.get(service)?.purgedAt.toISOString() ?? null,
        deletedRows: reported.get(service)?.deletedRows ?? null,
      })),
    };
  }

  /**
   * Deletes for good the organizations whose grace period is over, at most
   * `limit` (rows locked with `SKIP LOCKED`, so instances share the work);
   * how many.
   */
  @Transactional()
  async deleteDue(now: Date, limit: number): Promise<number> {
    const due = await this.organizations.find({
      where: { status: 'deleting', deleteAfter: LessThanOrEqual(now) },
      order: { deleteAfter: 'ASC' },
      take: limit,
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    for (const entity of due) {
      entity.status = 'deleted';
      entity.deletedAt = now;
      await this.save(entity, now);
      await this.events.emit({
        eventType: 'organization.deleted',
        aggregateId: entity.id,
        aggregateVersion: entity.version,
        organizationId: entity.id,
        payload: { organizationId: entity.id },
      });
      this.logger.log(`Organization ${entity.id} deleted; services purge it`);
      if (this.options.purgingServices.length === 0) {
        await this.purgeOwn(entity, now);
      }
    }
    return due.length;
  }

  /** Every service's `tenant-purge.completed` (they arrive through the inbox). */
  @OnDomainEvent(EVENT_RECEIVED)
  async onEvent({ source, event }: ReceivedEvent): Promise<void> {
    if (event.eventType !== TENANT_PURGE_COMPLETED) return;
    const payload = event.payload as TenantPurgeCompletedPayload;
    if (payload.projectId !== null) return;
    await this.recordPurge(
      payload.organizationId,
      payload.service ?? source,
      payload.deletedRows,
      new Date(),
    );
  }

  /** A service's purge; Polis's own once every service has reported. */
  @Transactional()
  async recordPurge(
    organizationId: string,
    service: string,
    deletedRows: number,
    now: Date,
  ): Promise<void> {
    await this.purges
      .createQueryBuilder()
      .insert()
      .values({ organizationId, service, purgedAt: now, deletedRows })
      .orIgnore()
      .execute();
    const entity = await this.organizations.findOne({
      where: { id: organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity || entity.status !== 'deleted' || entity.purgedAt) return;
    const done = await this.purges.countBy({
      organizationId,
      service: In([...this.options.purgingServices]),
    });
    if (done >= new Set(this.options.purgingServices).size) {
      await this.purgeOwn(entity, now);
    }
  }

  /** Polis's rows of the organization; the organization stays as a tombstone. */
  private async purgeOwn(entity: OrganizationEntity, now: Date) {
    const deleted = await this.purger.purge({
      organizationId: entity.id,
      projectId: null,
    });
    entity.purgedAt = now;
    entity.name = entity.slug;
    entity.settings = {};
    await this.save(entity, now);
    this.logger.log(
      `Organization ${entity.id} purged (${deleted} rows in Polis)`,
    );
  }

  /**
   * Frees the slugs of organizations deleted more than `days` ago, so old
   * links never reach a new organization meanwhile; how many.
   */
  @Transactional()
  async releaseSlugs(now: Date, days: number): Promise<number> {
    const result = await this.organizations
      .createQueryBuilder()
      .update()
      .set({ slug: () => `'deleted-' || id` })
      .where("status = 'deleted' AND deleted_at < :before", {
        before: new Date(now.getTime() - days * DAY_MS),
      })
      .andWhere("slug NOT LIKE 'deleted-%'")
      .execute();
    return result.affected ?? 0;
  }

  private async load(id: string): Promise<OrganizationEntity> {
    const entity = await this.organizations.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) throw new NotFoundException(`Organization ${id} not found`);
    return entity;
  }

  private async save(entity: OrganizationEntity, now: Date): Promise<void> {
    entity.updatedAt = now;
    entity.version += 1;
    await this.organizations.save(entity);
  }
}

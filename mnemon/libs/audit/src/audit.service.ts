import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, type Repository } from 'typeorm';

import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
  type DomainEvent,
  type Page,
  type PageRequest,
} from '@mnemon/core';

import { AuditEntryEntity } from './audit-entry.entity.js';
import {
  eventTypeFilter,
  likePrefix,
  type AuditFilters,
} from './audit-query.js';
import type { AuditServiceName } from './audit-services.js';
import { capPayload } from './payload.js';

/** The audit entries: recorded from events, listed, pruned. */
@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditEntryEntity)
    private readonly entries: Repository<AuditEntryEntity>,
  ) {}

  /**
   * Records an organization's event (in the inbox's transaction); one
   * recorded already is left as it is. False when it wasn't new.
   */
  async record(
    service: AuditServiceName,
    event: DomainEvent,
    now = new Date(),
  ): Promise<boolean> {
    if (!event.organizationId) {
      return false;
    }
    const { payload, truncated } = capPayload(
      (event.payload ?? {}) as Record<string, unknown>,
    );
    const result = await this.entries
      .createQueryBuilder()
      .insert()
      .into(AuditEntryEntity)
      .values({
        id: event.eventId,
        organizationId: event.organizationId,
        projectId: event.projectId,
        service,
        eventType: event.eventType,
        schemaVersion: event.schemaVersion,
        aggregateId: event.aggregateId,
        aggregateVersion: event.aggregateVersion,
        actorSub: event.actor?.sub ?? null,
        actorType: event.actor?.sub_type ?? null,
        actorActedFor: event.actor?.act?.sub ?? null,
        occurredAt: new Date(event.occurredAt),
        recordedAt: now,
        // jsonb: TypeORM's deep-partial type can't take a free record.
        payload: payload as never,
        payloadTruncated: truncated,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return Array.isArray(result.raw) && result.raw.length > 0;
  }

  /** The organization's entries, newest first, a page at a time. */
  async list(
    organizationId: string,
    filters: AuditFilters,
    page: PageRequest,
  ): Promise<Page<AuditEntryEntity>> {
    const binding = cursorBinding({
      sort: 'occurredAt',
      direction: 'DESC',
      filters: {
        organizationId,
        ...filters,
        from: filters.from?.toISOString(),
        to: filters.to?.toISOString(),
      },
    });
    const query = this.entries
      .createQueryBuilder('entry')
      .where('entry.organizationId = :organizationId', { organizationId });
    if (filters.projectId) {
      query.andWhere('entry.projectId = :projectId', {
        projectId: filters.projectId,
      });
    }
    if (filters.service) {
      query.andWhere('entry.service = :service', { service: filters.service });
    }
    if (filters.eventType) {
      const type = eventTypeFilter(filters.eventType);
      if ('exact' in type) {
        query.andWhere('entry.eventType = :eventType', {
          eventType: type.exact,
        });
      } else {
        query.andWhere("entry.eventType LIKE :eventType ESCAPE '\\'", {
          eventType: likePrefix(type.prefix),
        });
      }
    }
    if (filters.actor) {
      query.andWhere(
        new Brackets((actor) =>
          actor
            .where('entry.actorSub = :actor')
            .orWhere('entry.actorActedFor = :actor'),
        ),
        { actor: filters.actor },
      );
    }
    if (filters.aggregateId) {
      query.andWhere('entry.aggregateId = :aggregateId', {
        aggregateId: filters.aggregateId,
      });
    }
    if (filters.from) {
      query.andWhere('entry.occurredAt >= :from', { from: filters.from });
    }
    if (filters.to) {
      query.andWhere('entry.occurredAt < :to', { to: filters.to });
    }
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(
        new Brackets((after) =>
          after
            .where('entry.occurredAt < :key')
            .orWhere('(entry.occurredAt = :key AND entry.id < :id)'),
        ),
        { key: new Date(position.key), id: position.id },
      );
    }
    const rows = await query
      .orderBy('entry.occurredAt', 'DESC')
      .addOrderBy('entry.id', 'DESC')
      .take(page.limit + 1)
      .getMany();

    const items = rows.slice(0, page.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > page.limit && last
          ? encodeCursor({ key: last.occurredAt, id: last.id }, binding)
          : null,
    };
  }

  /** One of the organization's entries; another's is a 404. */
  async get(organizationId: string, id: string): Promise<AuditEntryEntity> {
    const entry = await this.entries.findOneBy({ organizationId, id });
    if (!entry) {
      throw new NotFoundException(`Audit entry ${id} not found`);
    }
    return entry;
  }

  /**
   * Deletes up to `batch` entries that occurred before `before`; how many.
   * Instances pruning at once each take other rows.
   */
  async deleteBefore(before: Date, batch: number): Promise<number> {
    const [, affected]: [unknown, number] = await this.entries.query(
      `DELETE FROM audit_entries WHERE id IN (
         SELECT id FROM audit_entries WHERE occurred_at < $1
         ORDER BY occurred_at LIMIT $2 FOR UPDATE SKIP LOCKED
       )`,
      [before, batch],
    );
    return affected;
  }
}

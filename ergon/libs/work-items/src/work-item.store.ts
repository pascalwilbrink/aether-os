import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, In, type Repository } from 'typeorm';

import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
  findPage,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { WorkItemEntity } from './entities/index.js';

/**
 * Work items in the database, for the services of this module: loading
 * (and locking) one in an organization, saving, paging. Permissions are the
 * callers' (`WorkAccess`).
 */
@Injectable()
export class WorkItemStore {
  constructor(
    @InjectRepository(WorkItemEntity)
    private readonly items: Repository<WorkItemEntity>,
  ) {}

  /** 404 unless it's in the organization; `lock` takes it `FOR UPDATE`. */
  async get(
    organizationId: string,
    workItemId: string,
    lock = false,
  ): Promise<WorkItemEntity> {
    const entity = await this.items.findOne({
      where: { id: workItemId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Work item ${workItemId} not found`);
    }
    return entity;
  }

  /** Both, locked in ID order (so two callers never wait on each other). */
  async getPair(
    organizationId: string,
    a: string,
    b: string,
  ): Promise<[WorkItemEntity, WorkItemEntity]> {
    const [first, second] = a < b ? [a, b] : [b, a];
    const locked = new Map([
      [first, await this.get(organizationId, first, true)],
      [second, await this.get(organizationId, second, true)],
    ]);
    return [locked.get(a)!, locked.get(b)!];
  }

  /** The work item a `work-item.create` command made, if any. */
  findByCreationKey(
    organizationId: string,
    creationKey: string,
  ): Promise<WorkItemEntity | null> {
    return this.items.findOneBy({ organizationId, creationKey });
  }

  async insert(entity: WorkItemEntity): Promise<void> {
    await this.items.insert(entity);
  }

  async save(entity: WorkItemEntity): Promise<void> {
    await this.items.save(entity);
  }

  page(
    where: {
      organizationId: string;
      scopeId: string;
      status?: WorkItemEntity['status'];
      parentId?: string;
    },
    page: PageRequest,
  ): Promise<Page<WorkItemEntity>> {
    return findPage(
      this.items,
      {
        where: Object.fromEntries(
          Object.entries(where).filter(([, value]) => value !== undefined),
        ),
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
  }

  /**
   * A queue's work items (WorkQueuesService): those of the scope matching
   * the filter as the work is now, oldest first. Keyset pagination like
   * `findPage`, with the assignments' conditions as subqueries.
   */
  async pageMatching(
    scope: { organizationId: string; scopeId: string },
    filter: ApiTypes.WorkQueueFilter,
    page: PageRequest,
  ): Promise<Page<WorkItemEntity>> {
    const binding = cursorBinding({
      sort: 'createdAt',
      direction: 'ASC',
      filters: { ...scope, filter },
    });
    const query = this.items
      .createQueryBuilder('item')
      .where('item.organizationId = :organizationId', scope)
      .andWhere('item.scopeId = :scopeId', scope)
      .andWhere('item.status IN (:...statuses)', {
        statuses: filter.statuses ?? [
          'backlog',
          'todo',
          'in_progress',
          'in_review',
        ],
      });
    if (filter.types) {
      query.andWhere('item.type IN (:...types)', { types: filter.types });
    }
    if (filter.priorities) {
      query.andWhere('item.priority IN (:...priorities)', {
        priorities: filter.priorities,
      });
    }
    if (filter.departmentId) {
      query.andWhere('item.departmentId = :departmentId', filter);
    }
    if (filter.teamId) {
      query.andWhere('item.teamId = :teamId', filter);
    }
    const active = (role: string, alias: string, kind?: string, id?: string) =>
      `SELECT 1 FROM work_assignments ${alias} WHERE ${alias}.work_item_id = item.id AND ${alias}.status = 'active' AND ${alias}.role = '${role}'` +
      (kind
        ? ` AND ${alias}.assignee_kind = :${kind} AND ${alias}.assignee_id = :${id}`
        : '');
    if (filter.responsible?.kind === 'none') {
      query.andWhere(`NOT EXISTS (${active('responsible', 'r')})`);
    } else if (filter.responsible) {
      query.andWhere(
        `EXISTS (${active('responsible', 'r', 'responsibleKind', 'responsibleId')})`,
        {
          responsibleKind: filter.responsible.kind,
          responsibleId: filter.responsible.id,
        },
      );
    }
    if (filter.reviewer) {
      query.andWhere(
        `EXISTS (${active('reviewer', 'v', 'reviewerKind', 'reviewerId')})`,
        { reviewerKind: filter.reviewer.kind, reviewerId: filter.reviewer.id },
      );
    }
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(
        '(item.createdAt > :afterKey OR (item.createdAt = :afterKey AND item.id > :afterId))',
        { afterKey: position.key, afterId: position.id },
      );
    }
    const rows = await query
      .orderBy('item.createdAt', 'ASC')
      .addOrderBy('item.id', 'ASC')
      .take(page.limit + 1)
      .getMany();
    const items = rows.slice(0, page.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > page.limit && last
          ? encodeCursor({ key: last.createdAt, id: last.id }, binding)
          : null,
    };
  }

  /** Whether a child is neither done nor cancelled. */
  async hasOpenChildren(workItemId: string): Promise<boolean> {
    return this.items.exists({
      where: { parentId: workItemId, status: Not(In(['done', 'cancelled'])) },
    });
  }
}

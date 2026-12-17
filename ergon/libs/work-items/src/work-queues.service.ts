import {
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isDeepStrictEqual } from 'node:util';
import type { Repository } from 'typeorm';

import {
  ErgonEvents,
  findPage,
  ifMatches,
  isUniqueViolation,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { WorkQueueEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import {
  WorkQueueExistsError,
  WorkQueueLimitError,
} from './work-item.errors.js';
import { WorkItemsService } from './work-items.service.js';
import { WorkQueueMapper } from './work-queue.mapper.js';

type Response = ApiTypes.WorkQueueResponse;

/** Queues per project (or per organization, for work outside any project). */
export const MAX_QUEUES = 100;

/**
 * Work queues (ergon/CLAUDE.md, WorkQueue): named views of the work in a
 * project (or outside any) that waits for someone, by filter. Reading one
 * and its work needs the scope's read permission, managing one its write
 * permission, as for the work itself.
 */
@Injectable()
export class WorkQueuesService {
  constructor(
    @InjectRepository(WorkQueueEntity)
    private readonly queues: Repository<WorkQueueEntity>,
    private readonly items: WorkItemsService,
    private readonly assignments: WorkAssignmentsService,
    private readonly access: WorkAccess,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkQueueMapper,
  ) {}

  async list(
    organizationId: string,
    query: PageRequest & { projectId?: string },
  ): Promise<Page<Response>> {
    const { projectId, ...page } = query;
    this.access.assertCan(projectId ?? null, 'read');
    const entities = await findPage(
      this.queues,
      {
        where: { organizationId, scopeId: projectId ?? organizationId },
        sortBy: 'name',
        direction: 'ASC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(organizationId: string, queueId: string): Promise<Response> {
    const entity = await this.find(organizationId, queueId);
    this.assertCan(entity, 'read');
    return this.mapper.toResponse(entity);
  }

  /** The work items its filter picks now, oldest first. */
  async listItems(
    organizationId: string,
    queueId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.WorkItemResponse>> {
    const entity = await this.find(organizationId, queueId);
    this.assertCan(entity, 'read');
    return this.items.listMatching(entity, entity.filter, page);
  }

  @Transactional()
  async create(
    organizationId: string,
    request: ApiTypes.WorkQueueRequest,
  ): Promise<Response> {
    const projectId = request.projectId ?? null;
    this.access.assertCan(projectId, 'write');
    await this.access.assertAcceptsWrites({ organizationId, projectId });
    await this.check(organizationId, request);
    const count = await this.queues.countBy({
      organizationId,
      scopeId: projectId ?? organizationId,
    });
    if (count >= MAX_QUEUES) {
      throw new WorkQueueLimitError(MAX_QUEUES);
    }
    const entity = this.mapper.toEntity(
      organizationId,
      request,
      this.access.actor(),
      new Date(),
    );
    await this.saveNamed(entity, () => this.queues.insert(entity));
    await this.announce(entity, 'work-queue.created');
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    queueId: string,
    request: ApiTypes.WorkQueueUpdate,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const entity = await this.lock(organizationId, queueId, ifMatch);
    const content = this.mapper.content(request);
    if (
      Object.entries(content).every(([field, value]) =>
        isDeepStrictEqual(entity[field as keyof typeof content], value),
      )
    ) {
      return this.mapper.toResponse(entity);
    }
    await this.check(organizationId, request);
    Object.assign(entity, content, {
      updatedAt: new Date(),
      version: entity.version + 1,
    });
    await this.saveNamed(entity, () => this.queues.save(entity));
    await this.announce(entity, 'work-queue.updated');
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async remove(organizationId: string, queueId: string): Promise<void> {
    const entity = await this.lock(organizationId, queueId, undefined);
    await this.queues.delete({ id: entity.id });
    entity.version += 1;
    await this.announce(entity, 'work-queue.deleted');
  }

  /** 404 unless it's in the organization; its scope's permission is the caller's to check. */
  private async find(
    organizationId: string,
    queueId: string,
    lock = false,
  ): Promise<WorkQueueEntity> {
    const entity = await this.queues.findOne({
      where: { id: queueId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Work queue ${queueId} not found`);
    }
    return entity;
  }

  /** The scope's permission, with the queue's own 404 when its project is hidden. */
  private assertCan(entity: WorkQueueEntity, kind: 'read' | 'write'): void {
    try {
      this.access.assertCan(entity.projectId, kind);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException(`Work queue ${entity.id} not found`);
      }
      throw error;
    }
  }

  /** Locked for a change, with write permission, at the version asked for. */
  private async lock(
    organizationId: string,
    queueId: string,
    ifMatch: string | undefined,
  ): Promise<WorkQueueEntity> {
    const entity = await this.find(organizationId, queueId, true);
    this.assertCan(entity, 'write');
    await this.access.assertAcceptsWrites(entity);
    if (ifMatch !== undefined && !ifMatches(ifMatch, entity.version)) {
      throw new PreconditionFailedException(
        `Work queue ${entity.id} is at version ${entity.version}`,
      );
    }
    return entity;
  }

  /**
   * The owner is a person or a team the organization has; the filter's
   * responsible needs an ID unless it's `none`. Who the filter names
   * otherwise isn't checked: an unknown one matches nothing.
   */
  private async check(
    organizationId: string,
    request: ApiTypes.WorkQueueUpdate,
  ): Promise<void> {
    const problems: ConstructorParameters<
      typeof ValidationProblemException
    >[0] = [];
    const { owner, filter } = request;
    if (owner && owner.kind !== 'person' && owner.kind !== 'team') {
      problems.push({
        pointer: '/owner/kind',
        parameter: null,
        code: 'INVALID',
        detail: 'A queue is looked after by a person or a team.',
      });
    }
    const responsible = filter.responsible;
    if (responsible && (responsible.kind === 'none') !== !responsible.id) {
      problems.push({
        pointer: '/filter/responsible/id',
        parameter: null,
        code: 'INVALID',
        detail:
          responsible.kind === 'none'
            ? 'No ID for work nobody is responsible for.'
            : 'The assignee responsible needs an ID.',
      });
    }
    if (problems.length > 0) {
      throw new ValidationProblemException(problems);
    }
    if (owner) {
      await this.assignments.assertAssignable(
        organizationId,
        { ...owner, versionId: null },
        '/owner',
      );
    }
  }

  private async saveNamed(
    entity: WorkQueueEntity,
    save: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await save();
    } catch (error) {
      throw isUniqueViolation(error)
        ? new WorkQueueExistsError(entity.name)
        : error;
    }
  }

  private async announce(
    entity: WorkQueueEntity,
    eventType:
      'work-queue.created' | 'work-queue.updated' | 'work-queue.deleted',
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: this.mapper.toPayload(entity),
    });
  }
}

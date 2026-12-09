import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  KriterionEvents,
  mapPage,
  Transactional,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@kriterion/core';
import { TenancyService } from '@kriterion/tenancy';

import type { CreateEvaluatorRequest } from './dto/create-evaluator.request.js';
import type { EvaluatorResponse } from './dto/evaluator.response.js';
import type { UpdateEvaluatorRequest } from './dto/update-evaluator.request.js';
import { EvaluatorEntity } from './evaluator.entity.js';
import { EvaluatorArchivedError } from './evaluator.errors.js';
import { EvaluatorMapper } from './evaluator.mapper.js';

/**
 * Evaluators. The routes check the permissions (`org:read` to read,
 * `org:evaluator:write` to change, `platform:read` for platform services
 * reading one); writes need an active organization (Polis). Every change
 * bumps the evaluator's `version` and publishes an event in its
 * transaction.
 */
@Injectable()
export class EvaluatorsService {
  constructor(
    @InjectRepository(EvaluatorEntity)
    private readonly evaluators: Repository<EvaluatorEntity>,
    private readonly mapper: EvaluatorMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    dto: CreateEvaluatorRequest,
  ): Promise<EvaluatorResponse> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    const entity = this.mapper.toEntity(
      dto,
      organizationId,
      this.access.principal().sub,
      new Date(),
    );
    await this.evaluators.insert(entity);
    await this.events.emit({
      eventType: 'evaluator.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: {
        evaluatorId: entity.id,
        name: entity.name,
        createdBy: entity.createdBy,
        createdAt: entity.createdAt.toISOString(),
      },
    });

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<EvaluatorResponse>> {
    const entities = await findPage(
      this.evaluators,
      { where: { organizationId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    evaluatorId: string,
  ): Promise<EvaluatorResponse> {
    return this.mapper.toResponse(await this.load(organizationId, evaluatorId));
  }

  @Transactional()
  async update(
    organizationId: string,
    evaluatorId: string,
    dto: UpdateEvaluatorRequest,
  ): Promise<EvaluatorResponse> {
    const entity = await this.lockForChange(organizationId, evaluatorId);
    assertIfMatch(entity.version, `Evaluator ${evaluatorId}`);
    entity.name = dto.name;
    entity.description = dto.description;
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'evaluator.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: { evaluatorId: entity.id, name: entity.name },
    });

    return this.mapper.toResponse(entity);
  }

  /** Archiving is final and idempotent. */
  @Transactional()
  async archive(
    organizationId: string,
    evaluatorId: string,
  ): Promise<EvaluatorResponse> {
    const entity = await this.load(organizationId, evaluatorId, true);
    assertIfMatch(entity.version, `Evaluator ${evaluatorId}`);
    if (entity.status === 'archived') {
      return this.mapper.toResponse(entity);
    }
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    entity.status = 'archived';
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'evaluator.archived',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: { evaluatorId: entity.id },
    });

    return this.mapper.toResponse(entity);
  }

  /** For reads of an evaluator's versions: 404 unless it's the organization's. */
  async assertExists(
    organizationId: string,
    evaluatorId: string,
  ): Promise<EvaluatorEntity> {
    return this.load(organizationId, evaluatorId);
  }

  /** The organization's evaluator, or null. */
  async find(
    organizationId: string,
    evaluatorId: string,
  ): Promise<EvaluatorEntity | null> {
    return this.evaluators.findOneBy({ id: evaluatorId, organizationId });
  }

  /**
   * For changes to an evaluator and its versions: its organization accepts
   * writes, and it's active (`EVALUATOR_ARCHIVED`). Locks its row until the
   * caller's transaction ends, which serializes version numbering and
   * publishing.
   */
  @Transactional()
  async lockForChange(
    organizationId: string,
    evaluatorId: string,
  ): Promise<EvaluatorEntity> {
    const entity = await this.load(organizationId, evaluatorId, true);
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    if (entity.status !== 'active') {
      throw new EvaluatorArchivedError(evaluatorId);
    }
    return entity;
  }

  /**
   * Saves one change to an evaluator locked with `lockForChange` (its
   * published version, if given), bumping its version: the change's event's
   * `aggregateVersion`.
   */
  @Transactional()
  async recordChange(
    entity: EvaluatorEntity,
    publishedVersionId?: string | null,
  ): Promise<number> {
    if (publishedVersionId !== undefined) {
      entity.publishedVersionId = publishedVersionId;
    }
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.evaluators.save(entity);
    return entity.version;
  }

  /** Scoped to the organization: another organization's evaluator is a 404. */
  private async load(
    organizationId: string,
    evaluatorId: string,
    forUpdate = false,
  ): Promise<EvaluatorEntity> {
    const entity = await this.evaluators.findOne({
      where: { id: evaluatorId, organizationId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Evaluator ${evaluatorId} not found`);
    }
    return entity;
  }
}

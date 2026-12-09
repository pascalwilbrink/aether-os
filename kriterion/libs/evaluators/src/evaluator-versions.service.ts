import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  isUniqueViolation,
  KriterionEvents,
  mapPage,
  Transactional,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@kriterion/core';

import type { EvaluatorVersionRequest } from './dto/evaluator-version.request.js';
import type { EvaluatorVersionResponse } from './dto/evaluator-version.response.js';
import { nextEvaluatorVersionStatus } from './evaluator-transitions.js';
import { EvaluatorVersionEntity } from './evaluator-version.entity.js';
import { EvaluatorVersionMapper } from './evaluator-version.mapper.js';
import {
  EvaluatorVersionConflictError,
  EvaluatorVersionNotDraftError,
  EvaluatorVersionNotUsableError,
  InvalidEvaluatorVersionTransitionError,
} from './evaluator.errors.js';
import { EvaluatorsService } from './evaluators.service.js';

/** What a judgement needs of the version it judges with. */
export interface JudgingVersion {
  id: string;
  evaluatorId: string;
  rubric: string;
  model: EvaluatorVersionEntity['model'];
  passThreshold: number;
}

/**
 * An evaluator's versions: drafts change, one is published at a time.
 * Numbering and publishing lock the evaluator's row
 * (`EvaluatorsService.lockForChange`), so concurrent requests for one
 * evaluator take turns: numbers are gapless and only one version is
 * published.
 */
@Injectable()
export class EvaluatorVersionsService {
  constructor(
    @InjectRepository(EvaluatorVersionEntity)
    private readonly versions: Repository<EvaluatorVersionEntity>,
    private readonly mapper: EvaluatorVersionMapper,
    private readonly evaluators: EvaluatorsService,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    evaluatorId: string,
    dto: EvaluatorVersionRequest,
  ): Promise<EvaluatorVersionResponse> {
    const evaluator = await this.evaluators.lockForChange(
      organizationId,
      evaluatorId,
    );
    const current = await this.versions.maximum('version', { evaluatorId });
    const entity = this.mapper.toEntity(
      dto,
      { organizationId, evaluatorId },
      (current ?? 0) + 1,
      this.access.principal().sub,
      new Date(),
    );
    try {
      // TypeORM's insert types don't take jsonb columns typed as interfaces.
      await this.versions.insert(
        entity as Parameters<Repository<EvaluatorVersionEntity>['insert']>[0],
      );
    } catch (error) {
      // Can't happen while the evaluator is locked; the constraint is the backstop.
      if (isUniqueViolation(error)) {
        throw new EvaluatorVersionConflictError(evaluatorId, entity.version);
      }
      throw error;
    }
    await this.events.emit({
      eventType: 'evaluator-version.created',
      aggregateId: evaluatorId,
      aggregateVersion: await this.evaluators.recordChange(evaluator),
      organizationId,
      payload: {
        evaluatorId,
        evaluatorVersionId: entity.id,
        version: entity.version,
      },
    });

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    evaluatorId: string,
    page: PageRequest,
  ): Promise<Page<EvaluatorVersionResponse>> {
    await this.evaluators.assertExists(organizationId, evaluatorId);
    const entities = await findPage(
      this.versions,
      { where: { evaluatorId }, sortBy: 'version', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    evaluatorId: string,
    versionId: string,
  ): Promise<EvaluatorVersionResponse> {
    await this.evaluators.assertExists(organizationId, evaluatorId);
    return this.mapper.toResponse(await this.load(evaluatorId, versionId));
  }

  /** Replaces a draft's rubric, model and threshold. */
  @Transactional()
  async update(
    organizationId: string,
    evaluatorId: string,
    versionId: string,
    dto: EvaluatorVersionRequest,
  ): Promise<EvaluatorVersionResponse> {
    await this.evaluators.lockForChange(organizationId, evaluatorId);
    const entity = await this.load(evaluatorId, versionId, true);
    assertIfMatch(entity.revision, `Evaluator version ${versionId}`);
    if (entity.status !== 'draft') {
      throw new EvaluatorVersionNotDraftError(entity.id, entity.status);
    }
    entity.rubric = dto.rubric;
    entity.model = dto.model;
    entity.passThreshold = dto.passThreshold;
    entity.updatedAt = new Date();
    await this.versions.save(entity);

    return this.mapper.toResponse(entity);
  }

  /**
   * Publishes a draft and deprecates the evaluator's previously published
   * version, in one transaction. Publishing the published version returns
   * it unchanged.
   */
  @Transactional()
  async publish(
    organizationId: string,
    evaluatorId: string,
    versionId: string,
  ): Promise<EvaluatorVersionResponse> {
    const evaluator = await this.evaluators.lockForChange(
      organizationId,
      evaluatorId,
    );
    const version = await this.load(evaluatorId, versionId, true);
    assertIfMatch(version.revision, `Evaluator version ${versionId}`);
    const next = nextEvaluatorVersionStatus(version.status, 'publish');
    if (!next) {
      throw new InvalidEvaluatorVersionTransitionError(
        version.id,
        version.status,
        'published',
      );
    }
    if (next === version.status) {
      return this.mapper.toResponse(version);
    }

    const previousVersionId = evaluator.publishedVersionId;
    if (previousVersionId) {
      const previous = await this.load(evaluatorId, previousVersionId, true);
      previous.status = 'deprecated';
      previous.updatedAt = new Date();
      await this.versions.save(previous);
    }
    const now = new Date();
    version.status = next;
    version.publishedAt = now;
    version.updatedAt = now;
    await this.versions.save(version);

    await this.events.emit({
      eventType: 'evaluator-version.published',
      aggregateId: evaluatorId,
      aggregateVersion: await this.evaluators.recordChange(
        evaluator,
        version.id,
      ),
      organizationId,
      payload: {
        evaluatorId,
        evaluatorVersionId: version.id,
        version: version.version,
        previousVersionId,
      },
    });
    if (previousVersionId) {
      await this.events.emit({
        eventType: 'evaluator-version.deprecated',
        aggregateId: evaluatorId,
        aggregateVersion: await this.evaluators.recordChange(evaluator),
        organizationId,
        payload: { evaluatorId, evaluatorVersionId: previousVersionId },
      });
    }

    return this.mapper.toResponse(version);
  }

  /**
   * Deprecates the published version: new tasks can't pin the evaluator
   * until another is published. Deprecating a deprecated version returns it
   * unchanged.
   */
  @Transactional()
  async deprecate(
    organizationId: string,
    evaluatorId: string,
    versionId: string,
  ): Promise<EvaluatorVersionResponse> {
    const evaluator = await this.evaluators.lockForChange(
      organizationId,
      evaluatorId,
    );
    const version = await this.load(evaluatorId, versionId, true);
    assertIfMatch(version.revision, `Evaluator version ${versionId}`);
    const next = nextEvaluatorVersionStatus(version.status, 'deprecate');
    if (!next) {
      throw new InvalidEvaluatorVersionTransitionError(
        version.id,
        version.status,
        'deprecated',
      );
    }
    if (next === version.status) {
      return this.mapper.toResponse(version);
    }
    version.status = next;
    version.updatedAt = new Date();
    await this.versions.save(version);
    await this.events.emit({
      eventType: 'evaluator-version.deprecated',
      aggregateId: evaluatorId,
      aggregateVersion: await this.evaluators.recordChange(
        evaluator,
        evaluator.publishedVersionId === version.id ? null : undefined,
      ),
      organizationId,
      payload: { evaluatorId, evaluatorVersionId: version.id },
    });

    return this.mapper.toResponse(version);
  }

  /**
   * The version a judgement uses: the organization's, `published` or
   * `deprecated` (a task pinned it, so it keeps judging after it's
   * deprecated or its evaluator archived). Anything else, another
   * organization's or one that doesn't exist included, is
   * `EVALUATOR_VERSION_NOT_USABLE`.
   */
  async forJudging(
    organizationId: string,
    versionId: string,
  ): Promise<JudgingVersion> {
    const version = await this.versions.findOneBy({
      id: versionId,
      organizationId,
    });
    if (!version) {
      throw new EvaluatorVersionNotUsableError(
        versionId,
        'the organization has no such version',
      );
    }
    if (version.status === 'draft') {
      throw new EvaluatorVersionNotUsableError(
        versionId,
        'it is a draft, never published',
      );
    }
    return {
      id: version.id,
      evaluatorId: version.evaluatorId,
      rubric: version.rubric,
      model: version.model,
      passThreshold: version.passThreshold,
    };
  }

  /**
   * The version a suite's `judge` check pins (`../CLAUDE.md`, Offline
   * evaluations): the one it names, if it's the active evaluator's and
   * published or deprecated, else the evaluator's published version; or
   * why neither can be pinned.
   */
  async versionToPin(
    organizationId: string,
    evaluatorId: string,
    versionId: string | null,
  ): Promise<string | { problem: string }> {
    const evaluator = await this.evaluators.find(organizationId, evaluatorId);
    if (!evaluator) {
      return { problem: `the organization has no evaluator ${evaluatorId}` };
    }
    if (evaluator.status !== 'active') {
      return { problem: `evaluator ${evaluatorId} is archived` };
    }
    if (!versionId) {
      return (
        evaluator.publishedVersionId ?? {
          problem: `evaluator ${evaluatorId} has no published version`,
        }
      );
    }
    const version = await this.versions.findOneBy({
      id: versionId,
      evaluatorId,
    });
    if (!version || version.status === 'draft') {
      return {
        problem: `evaluator ${evaluatorId} has no published or deprecated version ${versionId}`,
      };
    }
    return version.id;
  }

  /** Scoped to the evaluator: another evaluator's version is a 404. */
  private async load(
    evaluatorId: string,
    versionId: string,
    forUpdate = false,
  ): Promise<EvaluatorVersionEntity> {
    const entity = await this.versions.findOne({
      where: { id: versionId, evaluatorId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Evaluator version ${versionId} not found`);
    }
    return entity;
  }
}

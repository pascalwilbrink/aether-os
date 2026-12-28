import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  FieldErrorCode,
  findPage,
  isUniqueViolation,
  KriterionEvents,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@kriterion/core';

import type { EvaluationComparisonRequest } from './dto/evaluation-comparison.dto.js';
import { EvaluationCancellations } from './evaluation-cancellations.js';
import { EvaluationComparisonEntity } from './evaluation-comparison.entity.js';
import { EvaluationComparisonMapper } from './evaluation-comparison.mapper.js';
import { ComparisonCompletedError } from './evaluation.errors.js';
import { EvaluationsService } from './evaluations.service.js';
import { pairCases } from './paired.js';

/**
 * Evaluation comparisons (../docs/skill-evolution.md, A paired comparison):
 * a baseline and a candidate agent version evaluated on one suite version
 * at once, as two evaluations started side by side (`EvaluationsService`
 * `insertSides`); `ComparisonProgress` ends them.
 */
@Injectable()
export class EvaluationComparisonsService {
  constructor(
    @InjectRepository(EvaluationComparisonEntity)
    private readonly comparisons: Repository<EvaluationComparisonEntity>,
    private readonly evaluations: EvaluationsService,
    private readonly cancellations: EvaluationCancellations,
    private readonly mapper: EvaluationComparisonMapper,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  /** The comparison, and whether this request started it (201) or a repeat (200). */
  async start(
    organizationId: string,
    projectId: string,
    dto: EvaluationComparisonRequest,
    idempotencyKey: string,
  ): Promise<{
    comparison: ApiTypes.EvaluationComparisonResponse;
    created: boolean;
  }> {
    if (dto.baselineAgentVersionId === dto.candidateAgentVersionId) {
      throw new ValidationProblemException([
        {
          pointer: '/candidateAgentVersionId',
          parameter: null,
          code: FieldErrorCode.INVALID,
          detail: 'The candidate must be another version than the baseline.',
        },
      ]);
    }
    const existing = await this.byIdempotencyKey(
      organizationId,
      idempotencyKey,
    );
    if (existing) return { comparison: existing, created: false };
    try {
      return {
        comparison: await this.insert(
          organizationId,
          projectId,
          dto,
          idempotencyKey,
        ),
        created: true,
      };
    } catch (error) {
      const raced =
        isUniqueViolation(error) &&
        (await this.byIdempotencyKey(organizationId, idempotencyKey));
      if (raced) return { comparison: raced, created: false };
      throw error;
    }
  }

  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & { suiteId?: string; agentId?: string },
  ): Promise<Page<ApiTypes.EvaluationComparisonResponse>> {
    const { suiteId, agentId, ...page } = query;
    const entities = await findPage(
      this.comparisons,
      {
        where: {
          organizationId,
          projectId,
          ...(suiteId ? { suiteId } : {}),
          ...(agentId ? { agentId } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  /** The comparison with both evaluations and its cases as far as they've run. */
  async detail(
    organizationId: string,
    projectId: string,
    comparisonId: string,
  ): Promise<ApiTypes.EvaluationComparisonDetail> {
    const comparison = await this.load(organizationId, projectId, comparisonId);
    const sides = await this.evaluations.entities(organizationId, projectId, [
      comparison.baselineEvaluationId,
      comparison.candidateEvaluationId,
    ]);
    const baseline = sides.find(
      (side) => side.id === comparison.baselineEvaluationId,
    );
    const candidate = sides.find(
      (side) => side.id === comparison.candidateEvaluationId,
    );
    if (!baseline || !candidate) {
      throw new NotFoundException(`Comparison ${comparisonId} not found`);
    }
    const [baselineResults, candidateResults] = await Promise.all([
      this.evaluations.allResults(baseline.id),
      this.evaluations.allResults(candidate.id),
    ]);
    return {
      ...this.mapper.toResponse(comparison),
      baseline: this.evaluations.toResponse(baseline),
      candidate: this.evaluations.toResponse(candidate),
      cases: pairCases(baselineResults, candidateResults),
    };
  }

  /**
   * Cancels a running comparison through its evaluations (which cancel it):
   * idempotent; a completed one is `COMPARISON_COMPLETED`.
   */
  @Transactional()
  async cancel(
    organizationId: string,
    projectId: string,
    comparisonId: string,
  ): Promise<ApiTypes.EvaluationComparisonResponse> {
    const comparison = await this.load(organizationId, projectId, comparisonId);
    if (comparison.status === 'completed') {
      throw new ComparisonCompletedError(comparisonId);
    }
    if (comparison.status === 'running') {
      await this.cancellations.cancelComparison(
        comparison.id,
        this.access.principal().sub,
      );
    }
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, comparisonId),
    );
  }

  @Transactional()
  private async insert(
    organizationId: string,
    projectId: string,
    dto: EvaluationComparisonRequest,
    idempotencyKey: string,
  ): Promise<ApiTypes.EvaluationComparisonResponse> {
    const id = uuidv7();
    const half = dto.maxCostUsd
      ? (Number(dto.maxCostUsd) / 2).toFixed(6)
      : undefined;
    const side = (agentVersionId: string, role: string) => ({
      dto: {
        suiteId: dto.suiteId,
        suiteVersion: dto.suiteVersion,
        agentId: dto.agentId,
        agentVersionId,
        serviceAccountId: dto.serviceAccountId,
        repetitions: dto.repetitions,
        ...(half ? { maxCostUsd: half } : {}),
      },
      idempotencyKey: `comparison:${id}:${role}`,
      comparisonId: id,
    });
    // The comparison's row first: its evaluations name it.
    const comparison = Object.assign(new EvaluationComparisonEntity(), {
      id,
      organizationId,
      projectId,
      suiteId: dto.suiteId,
      suiteVersionId: '',
      suiteVersion: 0,
      agentId: dto.agentId,
      baselineAgentVersionId: dto.baselineAgentVersionId,
      candidateAgentVersionId: dto.candidateAgentVersionId,
      baselineEvaluationId: '',
      candidateEvaluationId: '',
      serviceAccountId: dto.serviceAccountId,
      repetitions: dto.repetitions,
      heldOutCaseKeys: [] as string[],
      status: 'running',
      verdicts: null,
      maxCostUsd: dto.maxCostUsd ?? null,
      idempotencyKey,
      createdBy: this.access.principal().sub,
      createdAt: new Date(),
      completedAt: null,
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
    } satisfies EvaluationComparisonEntity);
    const {
      evaluations: [baseline, candidate],
      heldOutCaseKeys,
    } = await this.evaluations.insertSides(
      organizationId,
      projectId,
      [
        side(dto.baselineAgentVersionId, 'baseline'),
        side(dto.candidateAgentVersionId, 'candidate'),
      ],
      dto.heldOutTaskIds ?? [],
    );
    comparison.heldOutCaseKeys = heldOutCaseKeys;
    comparison.suiteVersionId = baseline.suiteVersionId;
    comparison.suiteVersion = baseline.suiteVersion;
    comparison.baselineEvaluationId = baseline.id;
    comparison.candidateEvaluationId = candidate.id;
    await this.comparisons.insert(
      comparison as Parameters<
        Repository<EvaluationComparisonEntity>['insert']
      >[0],
    );
    await this.emitStarted(comparison);
    return this.mapper.toResponse(comparison);
  }

  /**
   * Publishes `evaluation-comparison.started` again for the comparison a
   * key started (a command sent again: its sender may have missed it).
   */
  @Transactional()
  async announceStarted(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const comparison = await this.comparisons.findOneBy({
      organizationId,
      idempotencyKey,
    });
    if (comparison) await this.emitStarted(comparison);
  }

  private async emitStarted(
    comparison: EvaluationComparisonEntity,
  ): Promise<void> {
    await this.events.emit({
      eventType: 'evaluation-comparison.started',
      aggregateId: comparison.id,
      aggregateVersion: 1,
      organizationId: comparison.organizationId,
      projectId: comparison.projectId,
      payload: {
        comparisonId: comparison.id,
        idempotencyKey: comparison.idempotencyKey,
        suiteId: comparison.suiteId,
        suiteVersionId: comparison.suiteVersionId,
        agentId: comparison.agentId,
        baselineAgentVersionId: comparison.baselineAgentVersionId,
        candidateAgentVersionId: comparison.candidateAgentVersionId,
        baselineEvaluationId: comparison.baselineEvaluationId,
        candidateEvaluationId: comparison.candidateEvaluationId,
      },
    });
  }

  private async byIdempotencyKey(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<ApiTypes.EvaluationComparisonResponse | null> {
    const entity = await this.comparisons.findOneBy({
      organizationId,
      idempotencyKey,
    });
    return entity ? this.mapper.toResponse(entity) : null;
  }

  /** Scoped to the project: another project's comparison is a 404. */
  private async load(
    organizationId: string,
    projectId: string,
    comparisonId: string,
  ): Promise<EvaluationComparisonEntity> {
    const entity = await this.comparisons.findOneBy({
      id: comparisonId,
      organizationId,
      projectId,
    });
    if (!entity) {
      throw new NotFoundException(`Comparison ${comparisonId} not found`);
    }
    return entity;
  }
}

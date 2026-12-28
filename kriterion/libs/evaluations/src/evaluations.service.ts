import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  isUniqueViolation,
  KriterionEvents,
  mapPage,
  Transactional,
  type ApiTypes,
  type HephaestusEvents,
  type Page,
  type PageRequest,
} from '@kriterion/core';
import {
  SuiteVersionInvalidError,
  SuiteVersionsService,
} from '@kriterion/suites';
import { TenancyService } from '@kriterion/tenancy';

import type { EvaluationRequest } from './dto/evaluation.request.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { EvaluationTooLargeError } from './evaluation.errors.js';
import { EvaluationMapper } from './evaluation.mapper.js';

/** At most this many tasks (cases times repetitions) per evaluation. */
export const MAX_EVALUATION_TASKS = 100;

/**
 * Starting and reading evaluations (`../CLAUDE.md`, Offline evaluations).
 * Starting one sends Hephaestus a `task.create` command per case and
 * repetition through the outbox, in the evaluation's transaction;
 * `EvaluationProgress` follows Hephaestus's answers.
 */
@Injectable()
export class EvaluationsService {
  constructor(
    @InjectRepository(EvaluationEntity)
    private readonly evaluations: Repository<EvaluationEntity>,
    @InjectRepository(EvaluationResultEntity)
    private readonly results: Repository<EvaluationResultEntity>,
    private readonly mapper: EvaluationMapper,
    private readonly suiteVersions: SuiteVersionsService,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  /** The evaluation, and whether this request started it (201) or a repeat (200). */
  async start(
    organizationId: string,
    projectId: string,
    dto: EvaluationRequest,
    idempotencyKey: string,
  ): Promise<{ evaluation: ApiTypes.EvaluationResponse; created: boolean }> {
    const existing = await this.byIdempotencyKey(
      organizationId,
      idempotencyKey,
    );
    if (existing) {
      return { evaluation: existing, created: false };
    }
    try {
      return {
        evaluation: await this.insert(
          organizationId,
          projectId,
          dto,
          idempotencyKey,
        ),
        created: true,
      };
    } catch (error) {
      // Two requests with one key raced: the other one started it.
      const raced =
        isUniqueViolation(error) &&
        (await this.byIdempotencyKey(organizationId, idempotencyKey));
      if (raced) {
        return { evaluation: raced, created: false };
      }
      throw error;
    }
  }

  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & { suiteId?: string; agentId?: string },
  ): Promise<Page<ApiTypes.EvaluationResponse>> {
    const { suiteId, agentId, ...page } = query;
    const entities = await findPage(
      this.evaluations,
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

  async findById(
    organizationId: string,
    projectId: string,
    evaluationId: string,
  ): Promise<ApiTypes.EvaluationResponse> {
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, evaluationId),
    );
  }

  /**
   * Each of two agent versions' latest completed evaluation on the suite
   * version both were last evaluated on (docs/outcomes.md, the version
   * comparison); empty when they share none. Within a project when given.
   */
  async latestOnSharedSuite(
    organizationId: string,
    agentVersionIds: readonly [string, string],
    projectId?: string,
  ): Promise<Map<string, ApiTypes.EvaluationResponse>> {
    const completed = () => {
      const query = this.evaluations
        .createQueryBuilder('evaluation')
        .where('evaluation.organizationId = :organizationId', {
          organizationId,
        })
        .andWhere("evaluation.status = 'completed'")
        .andWhere('evaluation.agentVersionId IN (:...agentVersionIds)', {
          agentVersionIds: [...agentVersionIds],
        });
      return projectId
        ? query.andWhere('evaluation.projectId = :projectId', { projectId })
        : query;
    };
    const shared = await completed()
      .select('evaluation.suiteVersionId', 'suiteVersionId')
      .groupBy('evaluation.suiteVersionId')
      .having('count(DISTINCT evaluation.agentVersionId) = 2')
      .orderBy('max(evaluation.completedAt)', 'DESC')
      .limit(1)
      .getRawOne<{ suiteVersionId: string }>();
    const latest = new Map<string, ApiTypes.EvaluationResponse>();
    if (!shared) return latest;
    const evaluations = await completed()
      .andWhere('evaluation.suiteVersionId = :suiteVersionId', shared)
      .orderBy('evaluation.completedAt', 'DESC')
      .addOrderBy('evaluation.id', 'DESC')
      .getMany();
    for (const evaluation of evaluations) {
      if (!latest.has(evaluation.agentVersionId)) {
        latest.set(
          evaluation.agentVersionId,
          this.mapper.toResponse(evaluation),
        );
      }
    }
    return latest;
  }

  async listResults(
    organizationId: string,
    projectId: string,
    evaluationId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.EvaluationResultResponse>> {
    await this.load(organizationId, projectId, evaluationId);
    const entities = await findPage(
      this.results,
      { where: { evaluationId }, sortBy: 'ordinal', direction: 'ASC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResultResponse(entity));
  }

  @Transactional()
  private async insert(
    organizationId: string,
    projectId: string,
    dto: EvaluationRequest,
    idempotencyKey: string,
  ): Promise<ApiTypes.EvaluationResponse> {
    const {
      evaluations: [evaluation],
    } = await this.insertSides(organizationId, projectId, [
      { dto, idempotencyKey, comparisonId: null },
    ]);
    return this.mapper.toResponse(evaluation);
  }

  /**
   * Starts evaluations of one suite version side by side, in the caller's
   * transaction: their commands interleaved case by case and repetition
   * by repetition, so the sides' tasks start together (a comparison's
   * baseline and candidate). Every side's request names the same suite
   * version and repetitions.
   */
  @Transactional()
  async insertSides(
    organizationId: string,
    projectId: string,
    sides: readonly {
      dto: EvaluationRequest;
      idempotencyKey: string;
      comparisonId: string | null;
    }[],
    heldOutTaskIds: readonly string[] = [],
  ): Promise<{ evaluations: EvaluationEntity[]; heldOutCaseKeys: string[] }> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    const { dto: first } = sides[0];
    const run = await this.suiteVersions.forEvaluation(
      organizationId,
      first.suiteId,
      first.suiteVersion,
    );
    const heldOut = new Set(heldOutTaskIds);
    const heldOutCaseKeys = run.cases
      .filter((item) => item.sourceTaskId && heldOut.has(item.sourceTaskId))
      .map((item) => item.key);
    // A case with another project's repository or files can't run here.
    const leftOutCaseKeys = run.cases
      .filter((item) => item.projectId && item.projectId !== projectId)
      .map((item) => item.key);
    const cases = run.cases.filter(
      (item) =>
        !heldOutCaseKeys.includes(item.key) &&
        !leftOutCaseKeys.includes(item.key),
    );
    if (cases.length === 0) {
      throw new SuiteVersionInvalidError([
        leftOutCaseKeys.length > 0
          ? `Every case of suite version ${run.version} was made from a held-out task or uses another project's repository or files.`
          : `Every case of suite version ${run.version} was made from a held-out task.`,
      ]);
    }
    const tasks = cases.length * first.repetitions;
    if (tasks > MAX_EVALUATION_TASKS) {
      throw new EvaluationTooLargeError(tasks, MAX_EVALUATION_TASKS);
    }
    const now = new Date();
    const evaluations = sides.map(({ dto, idempotencyKey, comparisonId }) =>
      Object.assign(
        this.mapper.toEntity(
          dto,
          {
            organizationId,
            projectId,
            suiteVersionId: run.suiteVersionId,
            suiteVersion: run.version,
            results: tasks,
          },
          idempotencyKey,
          this.access.principal().sub,
          now,
        ),
        { comparisonId, leftOutCaseKeys },
      ),
    );
    for (const evaluation of evaluations) {
      // TypeORM's insert types don't take jsonb columns typed as interfaces.
      await this.evaluations.insert(
        evaluation as Parameters<Repository<EvaluationEntity>['insert']>[0],
      );
    }
    let ordinal = 0;
    for (const suiteCase of cases) {
      for (let repetition = 1; repetition <= first.repetitions; repetition++) {
        ordinal++;
        for (const [index, evaluation] of evaluations.entries()) {
          const result = this.mapper.toResultEntity(
            evaluation,
            suiteCase.key,
            repetition,
            ordinal,
          );
          await this.results.insert(
            result as Parameters<
              Repository<EvaluationResultEntity>['insert']
            >[0],
          );
          await this.events.send<HephaestusEvents.TaskCreate>('hephaestus', {
            eventId: result.id,
            eventType: 'task.create',
            aggregateId: result.id,
            aggregateVersion: 1,
            organizationId,
            projectId,
            payload: { task: taskFor(suiteCase, sides[index].dto) },
          });
        }
      }
    }
    for (const evaluation of evaluations) {
      await this.events.emit({
        eventType: 'evaluation.started',
        aggregateId: evaluation.id,
        aggregateVersion: 1,
        organizationId,
        projectId,
        payload: {
          evaluationId: evaluation.id,
          suiteId: evaluation.suiteId,
          suiteVersionId: evaluation.suiteVersionId,
          agentId: evaluation.agentId,
          agentVersionId: evaluation.agentVersionId,
          tasks,
        },
      });
    }
    return { evaluations, heldOutCaseKeys };
  }

  /** Evaluations by ID in the project, as they are (for comparisons). */
  async entities(
    organizationId: string,
    projectId: string,
    evaluationIds: readonly string[],
  ): Promise<EvaluationEntity[]> {
    return this.evaluations.findBy({
      organizationId,
      projectId,
      id: In([...evaluationIds]),
    });
  }

  /** Every result of an evaluation, in the suite's order (at most 100). */
  async allResults(evaluationId: string): Promise<EvaluationResultEntity[]> {
    return this.results.find({
      where: { evaluationId },
      order: { ordinal: 'ASC', id: 'ASC' },
    });
  }

  toResponse(entity: EvaluationEntity): ApiTypes.EvaluationResponse {
    return this.mapper.toResponse(entity);
  }

  private async byIdempotencyKey(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<ApiTypes.EvaluationResponse | null> {
    const entity = await this.evaluations.findOneBy({
      organizationId,
      idempotencyKey,
    });
    return entity ? this.mapper.toResponse(entity) : null;
  }

  /** Scoped to the project: another project's evaluation is a 404. */
  private async load(
    organizationId: string,
    projectId: string,
    evaluationId: string,
  ): Promise<EvaluationEntity> {
    const entity = await this.evaluations.findOneBy({
      id: evaluationId,
      organizationId,
      projectId,
    });
    if (!entity) {
      throw new NotFoundException(`Evaluation ${evaluationId} not found`);
    }
    return entity;
  }
}

/**
 * A case as Hephaestus's `CreateTaskRequest`, with the evaluated version
 * pinned. No review settings: nobody reviews an evaluation's tasks (policy
 * can still require approval, which the result records as
 * `awaiting_review`).
 */
export function taskFor(
  suiteCase: ApiTypes.SuiteCase,
  dto: Pick<
    EvaluationRequest,
    'agentId' | 'agentVersionId' | 'serviceAccountId'
  >,
): Record<string, unknown> {
  return {
    title: suiteCase.title,
    description: suiteCase.description,
    ...(suiteCase.expectedOutcome !== undefined
      ? { expectedOutcome: suiteCase.expectedOutcome }
      : {}),
    ...(suiteCase.requirements ? { requirements: suiteCase.requirements } : {}),
    ...(suiteCase.constraints ? { constraints: suiteCase.constraints } : {}),
    ...(suiteCase.deliverables ? { deliverables: suiteCase.deliverables } : {}),
    acceptanceCriteria: suiteCase.acceptanceCriteria,
    ...(suiteCase.repository ? { repository: suiteCase.repository } : {}),
    ...(suiteCase.inputFiles?.length
      ? { inputFiles: suiteCase.inputFiles }
      : {}),
    agentId: dto.agentId,
    agentVersionId: dto.agentVersionId,
    serviceAccountId: dto.serviceAccountId,
  };
}

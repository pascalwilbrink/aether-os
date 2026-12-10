import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, type Repository } from 'typeorm';

import { Transactional, type ApiTypes } from '@kriterion/core';

import { reached, sumUsd } from './cost.js';
import { EvaluationCancellations } from './evaluation-cancellations.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationUsage, type TaskUsage } from './evaluation-usage.js';
import { EvaluationEntity } from './evaluation.entity.js';

/** Kriterion's `sub`: who cancels an evaluation at its cost limit. */
const KRITERION = 'kriterion';

const NONE: TaskUsage = {
  modelCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: '0',
};

/**
 * What evaluations cost (`../CLAUDE.md`, Evaluations): their tasks' usage
 * from Pylon (`EvaluationUsage`), read live for `GET …/usage`, and checked
 * by `EvaluationCostMonitor` to keep `costUsd` current and cancel an
 * evaluation that reached its `maxCostUsd`.
 */
@Injectable()
export class EvaluationCosts {
  private readonly logger = new Logger(EvaluationCosts.name);

  constructor(
    @InjectRepository(EvaluationEntity)
    private readonly evaluations: Repository<EvaluationEntity>,
    @InjectRepository(EvaluationResultEntity)
    private readonly results: Repository<EvaluationResultEntity>,
    private readonly usage: EvaluationUsage,
    private readonly cancellations: EvaluationCancellations,
  ) {}

  /** The evaluation's usage now: totals and each result's. */
  async usageOf(
    organizationId: string,
    projectId: string,
    evaluationId: string,
  ): Promise<ApiTypes.EvaluationUsageResponse> {
    const evaluation = await this.evaluations.findOneBy({
      id: evaluationId,
      organizationId,
      projectId,
    });
    if (!evaluation) {
      throw new NotFoundException(`Evaluation ${evaluationId} not found`);
    }
    const results = await this.results.find({
      where: { evaluationId },
      order: { ordinal: 'ASC' },
      select: { id: true, caseKey: true, repetition: true, taskId: true },
    });
    const usage = await this.byTask(organizationId, results);
    const perResult = results.map((result) => ({
      resultId: result.id,
      caseKey: result.caseKey,
      repetition: result.repetition,
      taskId: result.taskId,
      ...((result.taskId && usage.get(result.taskId)) || NONE),
    }));
    return {
      evaluationId,
      checkedAt: new Date().toISOString(),
      ...total(perResult),
      results: perResult,
    };
  }

  /**
   * Evaluations whose cost needs checking: running ones, and those that
   * ended since their last check (their final cost).
   */
  async toCheck(limit: number): Promise<string[]> {
    const rows = await this.evaluations
      .createQueryBuilder('evaluation')
      .select('evaluation.id', 'id')
      .where(
        new Brackets((where) =>
          where
            .where(`evaluation.status = 'running'`)
            .orWhere('evaluation.cost_checked_at IS NULL')
            .orWhere(
              'evaluation.cost_checked_at < COALESCE(evaluation.completed_at, evaluation.cancelled_at)',
            ),
        ),
      )
      .orderBy('evaluation.cost_checked_at', 'ASC', 'NULLS FIRST')
      .limit(limit)
      .getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  /**
   * Asks Pylon what the evaluation cost so far (outside a transaction),
   * then records it and, for a running evaluation at its limit, cancels it
   * (`cost_limit`). Throws `UsageUnavailableError` when Pylon can't be
   * asked; nothing is recorded then.
   */
  async check(evaluationId: string): Promise<void> {
    const evaluation = await this.evaluations.findOneBy({ id: evaluationId });
    if (!evaluation) return;
    const results = await this.results.find({
      where: { evaluationId },
      select: { taskId: true },
    });
    const checkedAt = new Date();
    const usage = await this.byTask(evaluation.organizationId, results);
    const cost = sumUsd(
      results.map(
        ({ taskId }) => ((taskId && usage.get(taskId)) || NONE).costUsd,
      ),
    );
    await this.record(evaluationId, cost, checkedAt);
  }

  @Transactional()
  private async record(
    evaluationId: string,
    cost: string | null,
    checkedAt: Date,
  ): Promise<void> {
    const evaluation = await this.evaluations.findOne({
      where: { id: evaluationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!evaluation) return;
    evaluation.costUsd = cost;
    evaluation.costCheckedAt = checkedAt;
    await this.evaluations.save(evaluation);
    if (
      evaluation.status === 'running' &&
      evaluation.maxCostUsd !== null &&
      cost !== null &&
      reached(cost, evaluation.maxCostUsd)
    ) {
      this.logger.log(
        `Evaluation ${evaluationId} cost ${cost} of at most ${evaluation.maxCostUsd}: cancelled`,
      );
      await this.cancellations.cancelLocked(
        evaluation,
        'cost_limit',
        KRITERION,
      );
    }
  }

  private async byTask(
    organizationId: string,
    results: readonly Pick<EvaluationResultEntity, 'taskId'>[],
  ): Promise<Map<string, TaskUsage>> {
    const taskIds = results.flatMap(({ taskId }) => (taskId ? [taskId] : []));
    return taskIds.length > 0
      ? this.usage.byTask(organizationId, taskIds)
      : new Map();
  }
}

function total(usages: readonly TaskUsage[]): TaskUsage {
  return {
    modelCalls: usages.reduce((sum, each) => sum + each.modelCalls, 0),
    inputTokens: usages.reduce((sum, each) => sum + each.inputTokens, 0),
    outputTokens: usages.reduce((sum, each) => sum + each.outputTokens, 0),
    costUsd: sumUsd(usages.map((each) => each.costUsd)),
  };
}

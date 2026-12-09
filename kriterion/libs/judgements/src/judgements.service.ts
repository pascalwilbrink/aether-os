import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  FieldErrorCode,
  isUniqueViolation,
  KriterionEvents,
  Transactional,
  ValidationProblemException,
} from '@kriterion/core';
import { EvaluatorVersionsService } from '@kriterion/evaluators';

import type { JudgementRequest } from './dto/judgement.request.js';
import type { JudgementResponse } from './dto/judgement.response.js';
import { Judge } from './judge.js';
import { JudgementEntity } from './judgement.entity.js';
import { JudgementMapper } from './judgement.mapper.js';

/** The subjects' content together (CLAUDE.md, What a judgement is). */
export const MAX_SUBJECTS_BYTES = 512 * 1024;

/**
 * Judgements (CLAUDE.md, Decisions): only a task token judges, in its own
 * project (Krepis checks the route's `model:invoke` and the token's
 * project); the evaluator version must be usable; the model call goes
 * through Pylon with the caller's token (`Judge`). The `Idempotency-Key`
 * makes a repeat return the first judgement without calling the model
 * again; the model call happens outside any transaction, and the judgement
 * and its event are written together after it.
 */
@Injectable()
export class JudgementsService {
  constructor(
    @InjectRepository(JudgementEntity)
    private readonly judgements: Repository<JudgementEntity>,
    private readonly mapper: JudgementMapper,
    private readonly versions: EvaluatorVersionsService,
    private readonly judge: Judge,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  /** The judgement, and whether this request made it (201) or a repeat (200). */
  async create(
    organizationId: string,
    projectId: string,
    dto: JudgementRequest,
    idempotencyKey: string,
    token: string,
  ): Promise<{ judgement: JudgementResponse; created: boolean }> {
    const principal = this.access.principal();
    if (principal.subType !== 'service_account' || !principal.taskId) {
      throw new ForbiddenException(
        "Only a task's token asks for a judgement (it pays for the judge's model call).",
      );
    }
    const repeated = await this.judgements.findOneBy({
      organizationId,
      idempotencyKey,
    });
    if (repeated) {
      return { judgement: this.mapper.toResponse(repeated), created: false };
    }
    assertSubjectsSize(dto.subjects);
    const version = await this.versions.forJudging(
      organizationId,
      dto.evaluatorVersionId,
    );

    const answer = await this.judge.judge({
      token,
      executionId: dto.executionId,
      model: version.model,
      rubric: version.rubric,
      criterion: dto.criterion,
      subjects: dto.subjects,
    });

    const entity = this.mapper.toEntity({
      organizationId,
      projectId,
      taskId: principal.taskId,
      executionId: dto.executionId,
      round: dto.round,
      criterionKey: dto.criterion.key,
      evaluatorId: version.evaluatorId,
      evaluatorVersionId: version.id,
      idempotencyKey,
      threshold: dto.threshold ?? version.passThreshold,
      score: answer.score,
      reasoning: answer.reasoning,
      model: { provider: version.model.provider, model: version.model.model },
      inputTokens: answer.usage.inputTokens,
      outputTokens: answer.usage.outputTokens,
      createdBy: principal.sub,
      createdAt: new Date(),
    });
    try {
      await this.record(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      // Another request with this key won the race: its judgement stands.
      const winner = await this.judgements.findOneByOrFail({
        organizationId,
        idempotencyKey,
      });
      return { judgement: this.mapper.toResponse(winner), created: false };
    }
    return { judgement: this.mapper.toResponse(entity), created: true };
  }

  /** `task:read` in the project (the route); another project's is a 404. */
  async findById(
    organizationId: string,
    projectId: string,
    judgementId: string,
  ): Promise<JudgementResponse> {
    const entity = await this.judgements.findOneBy({
      id: judgementId,
      organizationId,
      projectId,
    });
    if (!entity) {
      throw new NotFoundException(`Judgement ${judgementId} not found`);
    }
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  private async record(entity: JudgementEntity): Promise<void> {
    // TypeORM's insert types don't take jsonb columns typed as interfaces.
    await this.judgements.insert(
      entity as Parameters<Repository<JudgementEntity>['insert']>[0],
    );
    await this.events.emit({
      eventType: 'judgement.recorded',
      aggregateId: entity.id,
      aggregateVersion: 1,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        judgementId: entity.id,
        taskId: entity.taskId,
        executionId: entity.executionId,
        round: entity.round,
        criterionKey: entity.criterionKey,
        evaluatorId: entity.evaluatorId,
        evaluatorVersionId: entity.evaluatorVersionId,
        threshold: entity.threshold,
        score: entity.score,
        passed: entity.passed,
      },
    });
  }

  /**
   * The mean score of the latest judgement of each of the task's criteria
   * (an evaluation result's judge score), or null without judgements.
   */
  async meanLatestScore(
    organizationId: string,
    taskId: string,
  ): Promise<number | null> {
    const judgements = await this.judgements.find({
      where: { organizationId, taskId },
      select: { criterionKey: true, score: true, createdAt: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    const latest = new Map<string, number>();
    for (const judgement of judgements) {
      if (!latest.has(judgement.criterionKey)) {
        latest.set(judgement.criterionKey, judgement.score);
      }
    }
    if (latest.size === 0) return null;
    return (
      [...latest.values()].reduce((sum, score) => sum + score, 0) / latest.size
    );
  }
}

function assertSubjectsSize(subjects: JudgementRequest['subjects']): void {
  const bytes = subjects.reduce(
    (total, subject) => total + Buffer.byteLength(subject.content),
    0,
  );
  if (bytes > MAX_SUBJECTS_BYTES) {
    throw new ValidationProblemException([
      {
        pointer: '/subjects',
        parameter: null,
        code: FieldErrorCode.INVALID,
        detail: `The subjects' content is ${bytes} bytes together; at most ${MAX_SUBJECTS_BYTES}.`,
      },
    ]);
  }
}

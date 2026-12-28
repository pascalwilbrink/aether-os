import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@kriterion/core';

import type { TaskOutcomeEntity } from './task-outcome.entity.js';

/** A counted outcome (with `task.created` seen and a final status) as the API's. */
@Injectable()
export class TaskOutcomeMapper {
  toResponse(entity: TaskOutcomeEntity): ApiTypes.AgentOutcome {
    const finishedAt = entity.finishedAt ?? entity.updatedAt;
    const createdAt = entity.createdAt ?? finishedAt;
    return {
      taskId: entity.taskId,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      topLevelTaskId: entity.topLevelTaskId ?? entity.taskId,
      parentTaskId: entity.parentTaskId,
      agentId: entity.agentId ?? '',
      agentVersionId: entity.agentVersionId ?? '',
      taskTemplateId: entity.taskTemplateId,
      taskTemplateVersion: entity.taskTemplateVersion,
      origin: entity.origin ?? 'person',
      status: entity.status ?? 'failed',
      failureReason: entity.failureReason,
      cancelledBy: entity.cancelledBy,
      createdAt: createdAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationSeconds: durationOf(entity),
      executions: entity.executions,
      verificationRounds: entity.verificationRounds,
      firstRoundPassed: entity.firstRoundPassed,
      agentReviewRounds: entity.agentReviewRounds,
      agentReviewBlockingFindings: entity.agentReviewBlockingFindings,
      review: entity.review,
      changesRequested: entity.changesRequested,
      delivery: entity.delivery,
      judgeScore: entity.judgeScore,
      costUsd: entity.costUsd,
      feedbackGood: Math.max(0, entity.feedbackGood),
      feedbackBad: Math.max(0, entity.feedbackBad),
      skills: entity.skills,
      knowledgeUsed: entity.knowledge.length,
      version: entity.version,
      updatedAt: entity.updatedAt.toISOString(),
    };
  }
}

/** Created to finished, without the time paused or waiting for a review. */
export function durationOf(entity: TaskOutcomeEntity): number | null {
  if (!entity.createdAt || !entity.finishedAt) return null;
  const seconds =
    (entity.finishedAt.getTime() - entity.createdAt.getTime()) / 1000 -
    entity.pausedSeconds -
    entity.reviewWaitSeconds;
  return Math.max(0, seconds);
}

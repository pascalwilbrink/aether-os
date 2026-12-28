import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import { AgentVersionsService } from '@hephaestus/agents';
import {
  HephaestusEvents,
  OnDomainEvent,
  type DomainEvent,
  type HephaestusEventTypes,
} from '@hephaestus/core';
import { TasksService } from '@hephaestus/tasks';

import { ExecutionEventsService } from './execution-events.service.js';
import { ExecutionKnowledgeService } from './execution-knowledge.service.js';
import { ExecutionsService } from './executions.service.js';

/** At most this many knowledge items in one `task.outcome-recorded`. */
const MAX_KNOWLEDGE = 500;

/**
 * `task.outcome-recorded` (docs/outcomes.md): when a task reaches a final
 * state, what only Hephaestus knows about how it went, for Kriterion's
 * outcomes: how many times the agent ran, the time it spent paused or
 * waiting for a review, the pinned skills its agent read and the knowledge
 * it used. Published in the same transaction as the task's final event, on
 * an aggregate of its own. IDs and numbers only.
 */
@Injectable()
export class TaskOutcomes {
  constructor(
    private readonly tasks: TasksService,
    private readonly executions: ExecutionsService,
    private readonly activity: ExecutionEventsService,
    private readonly knowledge: ExecutionKnowledgeService,
    private readonly versions: AgentVersionsService,
    private readonly events: HephaestusEvents,
  ) {}

  @OnDomainEvent('hephaestus.task.succeeded')
  @OnDomainEvent('hephaestus.task.failed')
  @OnDomainEvent('hephaestus.task.cancelled')
  async onTaskEnded(
    event: DomainEvent<
      | HephaestusEventTypes.TaskSucceeded
      | HephaestusEventTypes.TaskFailed
      | HephaestusEventTypes.TaskCancelled
    >,
  ): Promise<void> {
    const organizationId = event.organizationId;
    if (!organizationId) {
      return;
    }
    const taskId = event.payload.taskId;
    const facts = await this.tasks.outcomeFacts(organizationId, taskId);
    if (
      !facts ||
      (facts.status !== 'succeeded' &&
        facts.status !== 'failed' &&
        facts.status !== 'cancelled')
    ) {
      return;
    }
    const { executions, skills, knowledge } = await this.used(
      organizationId,
      taskId,
      facts,
    );
    await this.events.emit({
      eventType: 'task.outcome-recorded',
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      organizationId,
      projectId: facts.projectId,
      payload: {
        taskId,
        agentVersionId: facts.agentVersionId,
        status: facts.status,
        executions,
        pausedSeconds: facts.pausedSeconds,
        reviewWaitSeconds: facts.reviewWaitSeconds,
        skills,
        knowledge,
      },
    });
  }

  /**
   * How often the agent ran, the pinned skills it read and the knowledge
   * it used (what was pinned, then what it found and read).
   */
  async used(
    organizationId: string,
    taskId: string,
    facts: {
      agentId: string;
      agentVersionId: string;
      pinned: { itemId: string; version: number }[];
    },
  ): Promise<
    Pick<
      HephaestusEventTypes.TaskOutcomeRecorded,
      'executions' | 'skills' | 'knowledge'
    >
  > {
    const [executions, read, used, version] = await Promise.all([
      this.executions.countForTask(taskId),
      this.activity.skillsReadByTask(taskId),
      this.knowledge.usedByTask(taskId),
      this.versions
        .findById(organizationId, facts.agentId, facts.agentVersionId)
        .catch(() => null),
    ]);
    const opened = new Set(read);
    const skills = (version?.skills ?? [])
      .filter((skill) => skill.enabled && opened.has(skill.name))
      .map(({ name, version: pinned }) => ({ name, version: pinned }));
    const pinned = facts.pinned.map((item) => ({
      source: 'seshat' as const,
      refId: item.itemId,
      version: item.version,
      use: 'pinned' as const,
    }));
    const knowledge = [...pinned, ...used].slice(0, MAX_KNOWLEDGE);
    return { executions, skills, knowledge };
  }
}

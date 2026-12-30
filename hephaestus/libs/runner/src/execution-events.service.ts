import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { isUniqueViolation, type ApiTypes } from '@hephaestus/core';

import {
  ExecutionActivity,
  type NewExecutionEvent,
} from './execution-activity.js';
import { ExecutionEventEntity } from './execution-event.entity.js';
import { ExecutionHistory } from './execution-history.js';
import { ExecutionKnowledgeService } from './execution-knowledge.service.js';

const ACTIVE_STATUSES = new Set<ApiTypes.ExecutionStatus>([
  'provisioning',
  'running',
]);

/**
 * Executions' activity logs (docs/tasks.md, Activity): the runner and the
 * agent runtime record into one (`activityFor`); people follow it
 * (`GET …/executions/{executionId}/events`).
 */
@Injectable()
export class ExecutionEventsService {
  constructor(
    @InjectRepository(ExecutionEventEntity)
    private readonly events: Repository<ExecutionEventEntity>,
    private readonly history: ExecutionHistory,
    private readonly knowledge: ExecutionKnowledgeService,
  ) {}

  /**
   * The names of the skills a task's agent opened or read (Mastra's `skill`
   * and `skill_read` tools), from its executions' activity
   * (docs/outcomes.md). A name that's a path is its last part.
   */
  async skillsReadByTask(taskId: string): Promise<string[]> {
    const rows = await this.events
      .createQueryBuilder('event')
      .innerJoin('executions', 'execution', 'execution.id = event.execution_id')
      .select('event.input', 'input')
      .where('execution.task_id = :taskId', { taskId })
      .andWhere("event.type = 'tool_call'")
      .andWhere("event.tool_name IN ('skill', 'skill_read')")
      .getRawMany<{ input: string | null }>();
    const names = new Set<string>();
    for (const { input } of rows) {
      const name = skillNameIn(input);
      if (name) {
        names.add(name);
      }
    }
    return [...names];
  }

  /**
   * A task's latest activity across its executions, oldest first, for a
   * curator's evidence: what the runner and the agent did, already
   * shortened and redacted when recorded.
   */
  async recentForTask(
    taskId: string,
    limit: number,
  ): Promise<{ type: string; toolName: string | null; message: string }[]> {
    const rows = await this.events
      .createQueryBuilder('event')
      .innerJoin('executions', 'execution', 'execution.id = event.execution_id')
      .select('event.type', 'type')
      .addSelect('event.tool_name', 'toolName')
      .addSelect('event.message', 'message')
      .where('execution.task_id = :taskId', { taskId })
      .orderBy('execution.number', 'DESC')
      .addOrderBy('event.sequence', 'DESC')
      .limit(limit)
      .getRawMany<{ type: string; toolName: string | null; message: string }>();
    return rows.reverse();
  }

  /** An execution's activity log, to record into. */
  activityFor(executionId: string): ExecutionActivity {
    return new ExecutionActivity(
      executionId,
      (id, event) => this.append(id, event),
      (id, uses) => this.knowledge.record(id, uses),
    );
  }

  /**
   * Adds an event as the execution's next (its sequence, from the table);
   * tried again if another writer took that number first.
   */
  private async append(
    executionId: string,
    event: NewExecutionEvent,
  ): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.events.query(
          `INSERT INTO execution_events
             (id, execution_id, sequence, type, level, message, tool_name, input, output, text, input_tokens, output_tokens, created_at)
           SELECT $1, $2, COALESCE(MAX(sequence), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, now()
           FROM execution_events WHERE execution_id = $2`,
          [
            uuidv7(),
            executionId,
            event.type,
            event.level,
            event.message,
            event.toolName,
            event.input,
            event.output,
            event.text,
            event.inputTokens,
            event.outputTokens,
          ],
        );
        return;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= 3) {
          throw error;
        }
      }
    }
  }

  /**
   * Follows an execution's activity (the stream route): what comes after
   * `after` handed to `send`, every `pollMs` while the execution provisions
   * or runs, until it's over and everything's sent (its status returned) or
   * `stopped()` says the client went. The first read throws as `list` does
   * (a 404), before anything is sent.
   */
  async follow(
    organizationId: string,
    projectId: string,
    taskId: string,
    executionId: string,
    after: number,
    send: (events: ApiTypes.ExecutionEvent[]) => void,
    stopped: () => boolean,
    pollMs = 1000,
  ): Promise<ApiTypes.ExecutionStatus | null> {
    let cursor = after;
    for (;;) {
      const page = await this.list(
        organizationId,
        projectId,
        taskId,
        executionId,
        { after: cursor, limit: 200 },
      );
      if (stopped()) return null;
      if (page.items.length > 0) send(page.items);
      cursor = page.nextAfter;
      if (page.items.length === 200) continue;
      if (!ACTIVE_STATUSES.has(page.executionStatus)) {
        return page.executionStatus;
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      if (stopped()) return null;
    }
  }

  /**
   * Deletes the activity of executions that ended before `before`
   * (retention, `EXECUTION_EVENTS_RETENTION_DAYS`), `batch` rows at a time
   * (`SKIP LOCKED`, so instances share it); how many.
   */
  async prune(before: Date, batch = 5000): Promise<number> {
    let deleted = 0;
    for (;;) {
      const rows: unknown = await this.events.query(
        `DELETE FROM execution_events WHERE id IN (
           SELECT event.id FROM execution_events event
           JOIN executions execution ON execution.id = event.execution_id
           WHERE execution.ended_at < $1
           LIMIT $2
           FOR UPDATE OF event SKIP LOCKED
         )`,
        [before, batch],
      );
      // TypeORM's raw DELETE answers [rows, count] on Postgres.
      const count = Array.isArray(rows) ? Number(rows[1] ?? 0) : 0;
      deleted += count;
      if (count < batch) return deleted;
    }
  }

  /** What came after `after`, oldest first, and whether it's still going. */
  async list(
    organizationId: string,
    projectId: string,
    taskId: string,
    executionId: string,
    query: { after: number; limit: number },
  ): Promise<ApiTypes.ExecutionEventPage> {
    // 404 for another task's, project's or organization's execution.
    const executionStatus = await this.history.statusOf(
      organizationId,
      projectId,
      taskId,
      executionId,
    );
    const entities = await this.events.find({
      where: { executionId, sequence: MoreThan(query.after) },
      order: { sequence: 'ASC' },
      take: query.limit,
    });
    return {
      items: entities.map((entity) => ({
        sequence: entity.sequence,
        type: entity.type,
        level: entity.level,
        message: entity.message,
        toolName: entity.toolName,
        input: entity.input,
        output: entity.output,
        text: entity.text,
        inputTokens: entity.inputTokens,
        outputTokens: entity.outputTokens,
        createdAt: entity.createdAt.toISOString(),
      })),
      nextAfter: entities.at(-1)?.sequence ?? query.after,
      executionStatus,
    };
  }
}

/** The skill a `skill` or `skill_read` call named (`name` or `skillName`). */
export function skillNameIn(input: string | null): string | null {
  const match = /"(?:name|skillName)"\s*:\s*"([^"]{1,200})"/.exec(input ?? '');
  if (!match) {
    return null;
  }
  const parts = match[1].split('/').filter(Boolean);
  return parts.at(-1) ?? null;
}

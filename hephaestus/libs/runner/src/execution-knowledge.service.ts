import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { findPage, mapPage, type ApiTypes, type Page } from '@hephaestus/core';
import { TasksService } from '@hephaestus/tasks';

import type { KnowledgeUse } from './execution-activity.js';
import { ExecutionKnowledgeEntity } from './execution-knowledge.entity.js';

const TITLE_MAX = 300;

/**
 * The knowledge executions used (../../../../docs/knowledge.md, Search): what
 * the agents' knowledge and concept tools returned, kept once per execution,
 * item and version (`record`), and read by people per task
 * (`GET …/tasks/{taskId}/knowledge-used`).
 */
@Injectable()
export class ExecutionKnowledgeService {
  constructor(
    @InjectRepository(ExecutionKnowledgeEntity)
    private readonly uses: Repository<ExecutionKnowledgeEntity>,
    private readonly tasks: TasksService,
  ) {}

  /**
   * Keeps what a tool call returned: a new row per execution, item and
   * version, or one more use of it (`read` winning over `found`). The task
   * comes from the execution.
   */
  async record(
    executionId: string,
    uses: readonly KnowledgeUse[],
  ): Promise<void> {
    for (const use of uses) {
      await this.uses.query(
        `INSERT INTO execution_knowledge
           (id, task_id, execution_id, source, ref_id, version, kind, title, use, uses, first_used_at, last_used_at)
         SELECT $1, e.task_id, e.id, $3, $4, $5, $6, $7, $8, 1, $9, $9
         FROM executions e WHERE e.id = $2
         ON CONFLICT (execution_id, source, ref_id, version) DO UPDATE SET
           uses = execution_knowledge.uses + 1,
           last_used_at = excluded.last_used_at,
           use = CASE WHEN excluded.use = 'read' THEN 'read' ELSE execution_knowledge.use END,
           kind = COALESCE(excluded.kind, execution_knowledge.kind),
           title = COALESCE(excluded.title, execution_knowledge.title)`,
        [
          uuidv7(),
          executionId,
          use.source,
          use.refId,
          use.version ?? 0,
          use.kind,
          use.title === null ? null : use.title.slice(0, TITLE_MAX),
          use.use,
          // Milliseconds, as JavaScript has them: keyset cursors compare them.
          new Date(),
        ],
      );
    }
  }

  /** A task's knowledge used, in the order first used; 404 for another project's task. */
  /**
   * The knowledge a task's executions used, each item once at the latest
   * version it got, `read` winning over `found` (docs/outcomes.md).
   */
  async usedByTask(taskId: string): Promise<
    {
      source: 'seshat' | 'episteme';
      refId: string;
      version: number | null;
      use: 'found' | 'read';
    }[]
  > {
    const rows = await this.uses.find({
      where: { taskId },
      order: { firstUsedAt: 'ASC', id: 'ASC' },
      take: 5000,
    });
    const items = new Map<
      string,
      {
        source: 'seshat' | 'episteme';
        refId: string;
        version: number | null;
        use: 'found' | 'read';
      }
    >();
    for (const row of rows) {
      const key = `${row.source}:${row.refId}`;
      const version = row.version > 0 ? row.version : null;
      const known = items.get(key);
      items.set(key, {
        source: row.source,
        refId: row.refId,
        version:
          known?.version != null &&
          (version === null || known.version > version)
            ? known.version
            : version,
        use: known?.use === 'read' || row.use === 'read' ? 'read' : 'found',
      });
    }
    return [...items.values()];
  }

  async listForTask(
    organizationId: string,
    projectId: string,
    taskId: string,
    page: { limit: number; cursor?: string },
  ): Promise<Page<ApiTypes.KnowledgeUse>> {
    await this.tasks.findById(organizationId, projectId, taskId);
    const entities = await findPage(
      this.uses,
      { where: { taskId }, sortBy: 'firstUsedAt', direction: 'ASC' },
      page,
    );
    return mapPage(entities, (entity) => ({
      executionId: entity.executionId,
      source: entity.source,
      refId: entity.refId,
      version: entity.version > 0 ? entity.version : null,
      kind: entity.kind,
      title: entity.title,
      use: entity.use,
      uses: entity.uses,
      firstUsedAt: entity.firstUsedAt.toISOString(),
      lastUsedAt: entity.lastUsedAt.toISOString(),
    }));
  }
}

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  mapPage,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@kriterion/core';
import { EvaluationsService } from '@kriterion/evaluations';

import {
  EMPTY_ROW,
  MIN_COMPARABLE,
  measuresOf,
  verdicts,
  type MeasureRow,
  type OutcomeMeasures,
} from './measures.js';
import {
  GROUP_KEYS,
  measureColumns,
  sourceOf,
  whereOf,
  type OutcomeFilter,
} from './outcome-query.js';
import { RegressionsService } from './regressions.service.js';
import { TaskOutcomeEntity } from './task-outcome.entity.js';
import { TaskOutcomeMapper } from './task-outcome.mapper.js';

const MAX_GROUPS = 200;
const DEFAULT_WEEKS = 12;
const DAY_MS = 86_400_000;
const PRODUCTION: ApiTypes.OutcomeOrigin[] = [
  'person',
  'automation',
  'subtask',
];
const FINAL: ApiTypes.OutcomeStatus[] = ['succeeded', 'failed', 'cancelled'];

type SummaryQuery = Partial<
  Pick<
    OutcomeFilter,
    | 'agentId'
    | 'agentVersionId'
    | 'projectId'
    | 'taskTemplateId'
    | 'origin'
    | 'skill'
  >
> & { groupBy?: ApiTypes.OutcomeGrouping; from?: string; to?: string };

interface ComparisonQuery {
  versionId?: string;
  againstVersionId?: string;
  sameTemplates?: boolean;
  projectId?: string;
}

/**
 * Agent outcomes read (docs/outcomes.md): measures in groups, two versions
 * compared, a project's outcomes. Summaries are SQL over `task_outcomes`.
 */
@Injectable()
export class OutcomesService {
  constructor(
    @InjectRepository(TaskOutcomeEntity)
    private readonly outcomes: Repository<TaskOutcomeEntity>,
    private readonly mapper: TaskOutcomeMapper,
    private readonly evaluations: EvaluationsService,
    private readonly access: AccessControl,
    private readonly regressions: RegressionsService,
  ) {}

  async summarize(
    organizationId: string,
    query: SummaryQuery,
    now = new Date(),
  ): Promise<ApiTypes.OutcomeSummaryResponse> {
    this.assertInsights(query.projectId);
    const to = query.to ? new Date(query.to) : now;
    const from = query.from
      ? new Date(query.from)
      : new Date(to.getTime() - DEFAULT_WEEKS * 7 * DAY_MS);
    const groupBy = query.groupBy ?? 'none';
    const filter: OutcomeFilter = {
      organizationId,
      agentId: query.agentId,
      agentVersionId: query.agentVersionId,
      projectId: query.projectId,
      taskTemplateId: query.taskTemplateId,
      origin: query.origin,
      skill: query.skill,
      from,
      to,
    };
    const groups = await this.measuresBy(filter, groupBy);
    return {
      groupBy,
      from: from.toISOString(),
      to: to.toISOString(),
      groups:
        groupBy === 'none' && groups.length === 0
          ? [{ key: null, measures: measuresOf(EMPTY_ROW, []) }]
          : groups,
    };
  }

  async compare(
    organizationId: string,
    agentId: string,
    query: ComparisonQuery,
  ): Promise<ApiTypes.VersionComparisonResponse> {
    this.assertInsights(query.projectId);
    return this.comparison(organizationId, agentId, query);
  }

  /**
   * `compare` without the caller's permissions, for Kriterion's own checks
   * (`RegressionMonitor`): 404 when the agent has no outcomes.
   */
  async comparison(
    organizationId: string,
    agentId: string,
    query: ComparisonQuery,
  ): Promise<ApiTypes.VersionComparisonResponse> {
    const base: OutcomeFilter = {
      organizationId,
      agentId,
      projectId: query.projectId,
    };
    const versions = await this.versionsOf(base);
    if (versions.length === 0) {
      throw new NotFoundException(`No outcomes of agent ${agentId}`);
    }
    const index = query.versionId
      ? versions.findIndex((version) => version.id === query.versionId)
      : versions.length - 1;
    const version = versions[index];
    if (!version) {
      throw new NotFoundException(
        `No outcomes of agent version ${query.versionId}`,
      );
    }
    const against = query.againstVersionId
      ? versions.find((candidate) => candidate.id === query.againstVersionId)
      : versions[index - 1];
    if (query.againstVersionId && !against) {
      throw new NotFoundException(
        `No outcomes of agent version ${query.againstVersionId}`,
      );
    }
    const templates =
      against && query.sameTemplates !== false
        ? await this.sharedTemplates(base, version.id, against.id)
        : null;
    const scope = templates ? { taskTemplateIds: templates } : {};
    const measures = (agentVersionId: string) =>
      this.measures({ ...base, ...scope, agentVersionId }, true);
    const versionMeasures = await measures(version.id);
    const againstMeasures = against ? await measures(against.id) : null;
    const evaluations = against
      ? await this.evaluations.latestOnSharedSuite(
          organizationId,
          [version.id, against.id],
          query.projectId,
        )
      : new Map<string, ApiTypes.EvaluationResponse>();
    const compared = (
      entry: { id: string; first: Date },
      entryMeasures: OutcomeMeasures,
    ): ApiTypes.ComparedVersion => {
      const evaluation = evaluations.get(entry.id);
      return {
        agentVersionId: entry.id,
        firstFinishedAt: entry.first.toISOString(),
        measures: entryMeasures,
        evaluation: evaluation
          ? {
              evaluationId: evaluation.id,
              projectId: evaluation.projectId,
              suiteId: evaluation.suiteId,
              suiteVersionId: evaluation.suiteVersionId,
              summary: evaluation.summary,
            }
          : null,
      };
    };
    return {
      agentId,
      version: compared(version, versionMeasures),
      against:
        against && againstMeasures ? compared(against, againstMeasures) : null,
      sameTemplates: templates !== null,
      taskTemplateIds: templates ?? [],
      verdicts: againstMeasures
        ? verdicts(versionMeasures, againstMeasures)
        : [],
      regressions: await this.regressions.ofVersion(organizationId, version.id),
    };
  }

  /**
   * Finished outcomes whose cost is still to read, finished before
   * `before` (their calls metered by then), oldest first.
   */
  async costsPending(
    before: Date,
    limit: number,
  ): Promise<{ taskId: string; organizationId: string }[]> {
    const rows: { task_id: string; organization_id: string }[] =
      await this.outcomes.query(
        `SELECT task_id, organization_id FROM task_outcomes
          WHERE status IS NOT NULL AND cost_checked_at IS NULL
            AND finished_at < $1
          ORDER BY finished_at LIMIT $2`,
        [before, limit],
      );
    return rows.map((row) => ({
      taskId: row.task_id,
      organizationId: row.organization_id,
    }));
  }

  /**
   * Records the cost read at `checkedAt`, unless the task finished again
   * after `before`, the round's cutoff (a retry: read on a later round).
   */
  async recordCost(
    taskId: string,
    costUsd: string | null,
    checkedAt: Date,
    before: Date,
  ): Promise<void> {
    await this.outcomes.query(
      `UPDATE task_outcomes SET cost_usd = $2, cost_checked_at = $3
        WHERE task_id = $1 AND cost_checked_at IS NULL AND finished_at < $4`,
      [taskId, costUsd, checkedAt, before],
    );
  }

  /** The agents whose counted outcomes changed since then, with their organization. */
  async agentsChangedSince(
    since: Date,
  ): Promise<{ organizationId: string; agentId: string }[]> {
    const rows: { organization_id: string; agent_id: string }[] =
      await this.outcomes.query(
        `SELECT DISTINCT organization_id, agent_id FROM task_outcomes
          WHERE updated_at >= $1 AND agent_id IS NOT NULL
            AND agent_version_id IS NOT NULL AND status IS NOT NULL
            AND origin IS DISTINCT FROM 'evaluation'`,
        [since],
      );
    return rows.map((row) => ({
      organizationId: row.organization_id,
      agentId: row.agent_id,
    }));
  }

  /** A project's counted outcomes, the latest finished first. */
  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & {
      agentId?: string;
      agentVersionId?: string;
      taskTemplateId?: string;
      status?: ApiTypes.OutcomeStatus;
      origin?: ApiTypes.OutcomeOrigin;
    },
  ): Promise<Page<ApiTypes.AgentOutcome>> {
    const { agentId, agentVersionId, taskTemplateId, status, origin, ...page } =
      query;
    const entities = await findPage(
      this.outcomes,
      {
        where: {
          organizationId,
          projectId,
          // Both set only once `task.created` and a final event are in.
          status: status ?? FINAL,
          origin: origin ?? PRODUCTION,
          ...(agentId ? { agentId } : {}),
          ...(agentVersionId ? { agentVersionId } : {}),
          ...(taskTemplateId ? { taskTemplateId } : {}),
        },
        sortBy: 'finishedAt',
        direction: 'DESC',
        idColumn: 'taskId',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  /**
   * Across the organization: `org:insights:read`. Within one project
   * asked for: `task:read` there will do (404 when it isn't visible).
   */
  private assertInsights(projectId: string | undefined): void {
    if (this.access.hasOrganizationPermission('org:insights:read')) return;
    if (projectId) {
      this.access.assertProjectPermission(projectId, 'task:read');
      return;
    }
    throw new ForbiddenException('Missing permission org:insights:read');
  }

  /** The agent's versions with outcomes, by when their first finished. */
  private async versionsOf(
    filter: OutcomeFilter,
  ): Promise<{ id: string; first: Date }[]> {
    const { sql, params } = whereOf(filter);
    const rows: { id: string; first: Date | string }[] =
      await this.outcomes.query(
        `SELECT agent_version_id AS id, min(finished_at) AS first
           FROM task_outcomes WHERE ${sql}
          GROUP BY agent_version_id ORDER BY first, id`,
        params,
      );
    return rows.map((row) => ({ id: row.id, first: new Date(row.first) }));
  }

  /**
   * The templates both versions ran, when each has at least 20 outcomes
   * from them; otherwise null (everything counts).
   */
  private async sharedTemplates(
    filter: OutcomeFilter,
    versionId: string,
    againstId: string,
  ): Promise<string[] | null> {
    const { sql, params } = whereOf({
      ...filter,
      agentVersionIds: [versionId, againstId],
    });
    const rows: { template: string; version: string; outcomes: string }[] =
      await this.outcomes.query(
        `SELECT task_template_id AS template, agent_version_id AS version, count(*) AS outcomes
           FROM task_outcomes WHERE ${sql} AND task_template_id IS NOT NULL
          GROUP BY task_template_id, agent_version_id`,
        params,
      );
    const byTemplate = new Map<string, Map<string, number>>();
    for (const row of rows) {
      const counts = byTemplate.get(row.template) ?? new Map<string, number>();
      counts.set(row.version, Number(row.outcomes));
      byTemplate.set(row.template, counts);
    }
    const shared = [...byTemplate].filter(([, counts]) => counts.size === 2);
    const total = (id: string) =>
      shared.reduce((sum, [, counts]) => sum + (counts.get(id) ?? 0), 0);
    if (
      shared.length === 0 ||
      total(versionId) < MIN_COMPARABLE ||
      total(againstId) < MIN_COMPARABLE
    ) {
      return null;
    }
    return shared.map(([template]) => template).sort();
  }

  private async measures(
    filter: OutcomeFilter,
    withoutInfrastructure = false,
  ): Promise<OutcomeMeasures> {
    const [group] = await this.measuresBy(
      filter,
      'none',
      withoutInfrastructure,
    );
    return group?.measures ?? measuresOf(EMPTY_ROW, []);
  }

  private async measuresBy(
    filter: OutcomeFilter,
    groupBy: ApiTypes.OutcomeGrouping,
    withoutInfrastructure = false,
  ): Promise<ApiTypes.OutcomeGroup[]> {
    const { from, sql, params } = sourceOf(filter, groupBy);
    const key = GROUP_KEYS[groupBy];
    const order = groupBy === 'week' ? 'key ASC' : 'outcomes DESC, key ASC';
    const rows: (MeasureRow & { key: string | null })[] =
      await this.outcomes.query(
        `SELECT ${key} AS key, ${measureColumns(withoutInfrastructure)}
           FROM ${from} WHERE ${sql}
          GROUP BY 1 ORDER BY ${order} NULLS LAST LIMIT ${MAX_GROUPS}`,
        params,
      );
    const failures: { key: string | null; reason: string; count: string }[] =
      await this.outcomes.query(
        `SELECT ${key} AS key, failure_reason AS reason, count(*) AS count
           FROM ${from}
          WHERE ${sql} AND status = 'failed' AND failure_reason IS NOT NULL
          GROUP BY 1, 2 ORDER BY count DESC, reason`,
        params,
      );
    return rows.map((row) => ({
      key: row.key,
      measures: measuresOf(
        row,
        failures
          .filter((failure) => failure.key === row.key)
          .map((failure) => ({
            reason: failure.reason,
            count: Number(failure.count),
          })),
      ),
    }));
  }

  /** Deletes outcomes last changed before `before`, at most `limit`; how many. */
  async deleteBefore(before: Date, limit: number): Promise<number> {
    const rows: unknown[] = await this.outcomes.query(
      `DELETE FROM task_outcomes WHERE task_id IN (
         SELECT task_id FROM task_outcomes
          WHERE coalesce(finished_at, updated_at) < $1 AND updated_at < $1
          LIMIT $2)
       RETURNING task_id`,
      [before, limit],
    );
    return rows.length;
  }
}

import type { ApiTypes } from '@kriterion/core';

/** Which outcomes count: always one organization's, finished, with an agent version. */
export interface OutcomeFilter {
  organizationId: string;
  agentId?: string;
  agentVersionId?: string;
  agentVersionIds?: readonly string[];
  projectId?: string;
  taskTemplateId?: string;
  taskTemplateIds?: readonly string[];
  /**
   * A skill's name: the outcomes that read a version of it (grouped by
   * skill version, see `sourceOf`).
   */
  skill?: string;
  /** Production (all but evaluations) when left out. */
  origin?: ApiTypes.OutcomeOrigin;
  from?: Date;
  to?: Date;
}

/** SQL for an outcome filter, with its parameters numbered from 1. */
export function whereOf(filter: OutcomeFilter): {
  sql: string;
  params: unknown[];
} {
  const params: unknown[] = [filter.organizationId];
  const clauses = [
    'organization_id = $1',
    'agent_version_id IS NOT NULL',
    'status IS NOT NULL',
  ];
  const add = (clause: (index: string) => string, value: unknown) => {
    params.push(value);
    clauses.push(clause(`$${params.length}`));
  };
  if (filter.origin) add((i) => `origin = ${i}`, filter.origin);
  else clauses.push(`origin <> 'evaluation'`);
  if (filter.agentId) add((i) => `agent_id = ${i}`, filter.agentId);
  if (filter.agentVersionId) {
    add((i) => `agent_version_id = ${i}`, filter.agentVersionId);
  }
  if (filter.agentVersionIds) {
    add((i) => `agent_version_id = ANY(${i}::uuid[])`, filter.agentVersionIds);
  }
  if (filter.projectId) add((i) => `project_id = ${i}`, filter.projectId);
  if (filter.taskTemplateId) {
    add((i) => `task_template_id = ${i}`, filter.taskTemplateId);
  }
  if (filter.taskTemplateIds) {
    add((i) => `task_template_id = ANY(${i}::uuid[])`, filter.taskTemplateIds);
  }
  if (filter.skill) {
    add(
      (i) =>
        `skills @> jsonb_build_array(jsonb_build_object('name', ${i}::text))`,
      filter.skill,
    );
  }
  if (filter.from) add((i) => `finished_at >= ${i}`, filter.from);
  if (filter.to) add((i) => `finished_at < ${i}`, filter.to);
  return { sql: clauses.join(' AND '), params };
}

export const GROUP_KEYS: Record<ApiTypes.OutcomeGrouping, string> = {
  none: 'NULL::text',
  agent_version: 'agent_version_id::text',
  week: `to_char(date_trunc('week', finished_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`,
  template: 'task_template_id::text',
  project: 'project_id::text',
  skill_version: `CASE WHEN sk.skill_name IS NULL THEN NULL ELSE sk.skill_name || '@' || sk.skill_version END`,
};

/**
 * The rows a grouping reads, its condition and parameters. For
 * `skill_version`: a row per skill version an outcome read (one with
 * nulls for none), only the named skill's versions when there is one;
 * then the null group holds the outcomes of the same agent versions that
 * didn't read it (what was observed beside it, not what it caused).
 */
export function sourceOf(
  filter: OutcomeFilter,
  groupBy: ApiTypes.OutcomeGrouping,
): { from: string; sql: string; params: unknown[] } {
  if (groupBy !== 'skill_version') {
    return { from: 'task_outcomes', ...whereOf(filter) };
  }
  const { sql, params } = whereOf({ ...filter, skill: undefined });
  if (!filter.skill) {
    return {
      from: `task_outcomes LEFT JOIN LATERAL (
          SELECT e->>'name' AS skill_name, e->>'version' AS skill_version
            FROM jsonb_array_elements(task_outcomes.skills) e
        ) sk ON true`,
      sql,
      params,
    };
  }
  params.push(filter.skill);
  const i = `$${params.length}`;
  return {
    from: `task_outcomes LEFT JOIN LATERAL (
        SELECT e->>'name' AS skill_name, e->>'version' AS skill_version
          FROM jsonb_array_elements(task_outcomes.skills) e
         WHERE e->>'name' = ${i}::text
      ) sk ON true`,
    sql: `${sql} AND (sk.skill_name IS NOT NULL OR agent_version_id IN (
        SELECT o.agent_version_id FROM task_outcomes o
         WHERE o.organization_id = $1
           AND o.skills @> jsonb_build_array(jsonb_build_object('name', ${i}::text))))`,
    params,
  };
}

/**
 * The aggregates every group's measures come from (docs/outcomes.md,
 * Measures). `withoutInfrastructure` leaves infrastructure failures out of
 * the success rate, as the version comparison does.
 */
export function measureColumns(withoutInfrastructure = false): string {
  const failedCounted = withoutInfrastructure
    ? `status = 'failed' AND failure_reason IS DISTINCT FROM 'infrastructure'`
    : `status = 'failed'`;
  return `
    count(*) AS outcomes,
    count(*) FILTER (WHERE status = 'succeeded') AS succeeded,
    count(*) FILTER (WHERE status = 'failed') AS failed,
    count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
    count(*) FILTER (WHERE status = 'failed' AND failure_reason = 'infrastructure') AS infrastructure,
    count(*) FILTER (WHERE NOT checked AND review = 'none' AND feedback_good <= 0 AND feedback_bad <= 0) AS unchecked,
    count(*) FILTER (WHERE status = 'succeeded') AS success_hits,
    count(*) FILTER (WHERE status = 'succeeded' OR (${failedCounted})) AS success_count,
    count(*) FILTER (WHERE first_round_passed) AS first_round_hits,
    count(*) FILTER (WHERE first_round_passed IS NOT NULL) AS first_round_count,
    count(*) FILTER (WHERE review = 'approved') AS accepted_hits,
    count(*) FILTER (WHERE review = 'rejected') AS rejected_hits,
    count(*) FILTER (WHERE review <> 'none') AS reviewed,
    count(*) FILTER (WHERE delivery = 'merged') AS merged_hits,
    count(*) FILTER (WHERE delivery IN ('merged', 'closed_unmerged')) AS merged_count,
    coalesce(sum(greatest(feedback_good, 0)), 0) AS good,
    coalesce(sum(greatest(feedback_good, 0) + greatest(feedback_bad, 0)), 0) AS rated,
    avg(judge_score) AS mean_judge_score,
    avg(verification_rounds) FILTER (WHERE verification_rounds > 0) AS mean_rounds,
    percentile_cont(0.5) WITHIN GROUP (
      ORDER BY greatest(0, extract(epoch FROM finished_at - created_at) - paused_seconds - review_wait_seconds)
    ) FILTER (WHERE created_at IS NOT NULL) AS median_duration,
    count(*) FILTER (WHERE cost_usd IS NOT NULL) AS costed,
    count(*) FILTER (WHERE cost_usd IS NOT NULL AND status = 'succeeded') AS costed_succeeded,
    sum(cost_usd)::numeric(18, 6)::text AS cost_usd`;
}

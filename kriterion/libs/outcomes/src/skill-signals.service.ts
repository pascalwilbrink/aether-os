import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Transactional } from 'typeorm-transactional';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { KriterionEvents, type KriterionEventPayloads } from '@kriterion/core';

import { SkillSignalEntity } from './skill-signal.entity.js';
import { TaskOutcomeEntity } from './task-outcome.entity.js';

const DAY_MS = 86_400_000;
/** How far back a signal looks, and how long its window is. */
export const SIGNAL_WINDOW_DAYS = 28;
/** The Monday windows are counted from. */
const EPOCH_MONDAY = Date.UTC(1970, 0, 5);

/** Thresholds (docs/skill-evolution.md, Signals). */
export const OPPORTUNITY_MIN_OUTCOMES = 10;
export const OPPORTUNITY_TASKS = 10;
/** At most this many of an opportunity's other tasks for its target suite. */
export const OPPORTUNITY_SUITE_TASKS = 50;
export const STRUGGLING_MIN_OUTCOMES = 20;
/** Under this first-round pass rate a skill version is struggling. */
export const STRUGGLING_BELOW = 0.5;
export const STRUGGLING_TASKS = 20;

/** The Monday the four-week window holding `now` starts on (`YYYY-MM-DD`). */
export function windowStartOf(now: Date): string {
  const span = SIGNAL_WINDOW_DAYS * DAY_MS;
  const start =
    EPOCH_MONDAY + Math.floor((now.getTime() - EPOCH_MONDAY) / span) * span;
  return new Date(start).toISOString().slice(0, 10);
}

/** A task that went well: first round passed, not sent back, not rated bad. */
const WENT_WELL = `status = 'succeeded' AND first_round_passed IS TRUE
  AND review IN ('none', 'approved') AND feedback_bad <= 0`;

/** Real work in the window: production outcomes finished in it. */
const IN_WINDOW = `finished_at >= $1 AND finished_at < $2
  AND origin <> 'evaluation' AND agent_version_id IS NOT NULL
  AND agent_id IS NOT NULL`;

/** Organizations whose outcomes changed since `$3`. */
const CHANGED = `organization_id IN (
  SELECT DISTINCT organization_id FROM task_outcomes WHERE updated_at >= $3)`;

type Opportunity = KriterionEventPayloads['skill-opportunity.detected'];
type Struggling = KriterionEventPayloads['skill-version.struggling'];

/**
 * Skill signals from outcomes (docs/skill-evolution.md, Signals):
 * opportunities and struggling skill versions, detected over the four
 * weeks before now, recorded and announced once per subject and window.
 */
@Injectable()
export class SkillSignalsService {
  constructor(
    @InjectRepository(TaskOutcomeEntity)
    private readonly outcomes: Repository<TaskOutcomeEntity>,
    @InjectRepository(SkillSignalEntity)
    private readonly signals: Repository<SkillSignalEntity>,
    private readonly events: KriterionEvents,
  ) {}

  /** Opportunities in organizations whose outcomes changed since `since`. */
  async opportunities(
    now: Date,
    since: Date,
  ): Promise<
    (Omit<Opportunity, 'opportunityId'> & { organizationId: string })[]
  > {
    const from = new Date(now.getTime() - SIGNAL_WINDOW_DAYS * DAY_MS);
    const groups: {
      organization_id: string;
      agent_id: string;
      task_template_id: string;
      outcomes: string;
      without_skill: string;
    }[] = await this.outcomes.query(
      `SELECT organization_id, agent_id, task_template_id,
              count(*) AS outcomes,
              count(*) FILTER (WHERE jsonb_array_length(skills) = 0) AS without_skill
         FROM task_outcomes
        WHERE ${IN_WINDOW} AND ${CHANGED}
          AND task_template_id IS NOT NULL AND ${WENT_WELL}
        GROUP BY 1, 2, 3
       HAVING count(*) >= ${OPPORTUNITY_MIN_OUTCOMES}
          AND count(*) FILTER (WHERE jsonb_array_length(skills) = 0) * 2 > count(*)`,
      [from, now, since],
    );
    const windowStart = windowStartOf(now);
    const found = [];
    for (const group of groups) {
      // The best of those that read no skill: judged highest, rated good, latest.
      const tasks: { task_id: string; project_id: string }[] =
        await this.outcomes.query(
          `SELECT task_id, project_id FROM task_outcomes
            WHERE ${IN_WINDOW} AND organization_id = $3 AND agent_id = $4
              AND task_template_id = $5 AND ${WENT_WELL}
              AND jsonb_array_length(skills) = 0
            ORDER BY judge_score DESC NULLS LAST, feedback_good DESC,
                     finished_at DESC, task_id
            LIMIT ${OPPORTUNITY_TASKS}`,
          [
            from,
            now,
            group.organization_id,
            group.agent_id,
            group.task_template_id,
          ],
        );
      // The rest of the agent's finished work from the template, however
      // it went: a target suite for what's proposed from the best.
      const others: { task_id: string }[] = await this.outcomes.query(
        `SELECT task_id FROM task_outcomes
          WHERE ${IN_WINDOW} AND organization_id = $3 AND agent_id = $4
            AND task_template_id = $5 AND status IN ('succeeded', 'failed')
            AND NOT (task_id = ANY($6::uuid[]))
          ORDER BY finished_at DESC, task_id
          LIMIT ${OPPORTUNITY_SUITE_TASKS}`,
        [
          from,
          now,
          group.organization_id,
          group.agent_id,
          group.task_template_id,
          tasks.map((task) => task.task_id),
        ],
      );
      found.push({
        organizationId: group.organization_id,
        agentId: group.agent_id,
        taskTemplateId: group.task_template_id,
        windowStart,
        outcomes: Number(group.outcomes),
        withoutSkill: Number(group.without_skill),
        projectId: mostCommon(tasks.map((task) => task.project_id)),
        taskIds: tasks.map((task) => task.task_id),
        suiteTaskIds: others.map((task) => task.task_id),
      });
    }
    return found;
  }

  /** Struggling skill versions in organizations whose outcomes changed since `since`. */
  async struggling(
    now: Date,
    since: Date,
  ): Promise<
    (Omit<Struggling, 'strugglingId'> & { organizationId: string })[]
  > {
    const from = new Date(now.getTime() - SIGNAL_WINDOW_DAYS * DAY_MS);
    const versions: {
      organization_id: string;
      name: string;
      version: string;
      hits: string;
      count: string;
    }[] = await this.outcomes.query(
      `SELECT organization_id, e->>'name' AS name, e->>'version' AS version,
              count(*) FILTER (WHERE first_round_passed) AS hits,
              count(*) AS count
         FROM task_outcomes, jsonb_array_elements(skills) e
        WHERE ${IN_WINDOW} AND ${CHANGED} AND first_round_passed IS NOT NULL
          AND e->>'name' IS NOT NULL AND e->>'version' IS NOT NULL
        GROUP BY 1, 2, 3
       HAVING count(*) >= ${STRUGGLING_MIN_OUTCOMES}
          AND count(*) FILTER (WHERE first_round_passed) < ${STRUGGLING_BELOW} * count(*)`,
      [from, now, since],
    );
    const windowStart = windowStartOf(now);
    const found = [];
    const reads = `EXISTS (SELECT 1 FROM jsonb_array_elements(skills) e
        WHERE e->>'name' = $4 AND e->>'version' = $5)`;
    for (const version of versions) {
      const params = [
        from,
        now,
        version.organization_id,
        version.name,
        version.version,
      ];
      const [agent]: { agent_id: string }[] = await this.outcomes.query(
        `SELECT agent_id FROM task_outcomes
          WHERE ${IN_WINDOW} AND organization_id = $3
            AND first_round_passed IS FALSE AND ${reads}
          GROUP BY agent_id ORDER BY count(*) DESC, agent_id LIMIT 1`,
        params,
      );
      if (!agent) continue;
      const tasks: { task_id: string; project_id: string }[] =
        await this.outcomes.query(
          `SELECT task_id, project_id FROM task_outcomes
            WHERE ${IN_WINDOW} AND organization_id = $3 AND agent_id = $6
              AND first_round_passed IS FALSE AND ${reads}
            ORDER BY finished_at DESC, task_id
            LIMIT ${STRUGGLING_TASKS}`,
          [...params, agent.agent_id],
        );
      found.push({
        organizationId: version.organization_id,
        skillName: version.name,
        skillVersion: version.version,
        windowStart,
        firstRoundPassRate: {
          hits: Number(version.hits),
          count: Number(version.count),
        },
        agentId: agent.agent_id,
        projectId: mostCommon(tasks.map((task) => task.project_id)),
        taskIds: tasks.map((task) => task.task_id),
      });
    }
    return found;
  }

  /** Records an opportunity unless its subject's window has one; whether it was new. */
  @Transactional()
  async recordOpportunity(
    found: Omit<Opportunity, 'opportunityId'> & { organizationId: string },
  ): Promise<boolean> {
    const { organizationId, ...rest } = found;
    const id = uuidv7();
    const payload: Opportunity = { opportunityId: id, ...rest };
    if (
      !(await this.insert(
        id,
        organizationId,
        'opportunity',
        `${found.agentId}:${found.taskTemplateId}`,
        found.windowStart,
        payload,
      ))
    ) {
      return false;
    }
    await this.events.emit({
      eventType: 'skill-opportunity.detected',
      aggregateId: id,
      aggregateVersion: 1,
      organizationId,
      projectId: null,
      payload,
    });
    return true;
  }

  /** Records a struggling skill version unless its window has it; whether it was new. */
  @Transactional()
  async recordStruggling(
    found: Omit<Struggling, 'strugglingId'> & { organizationId: string },
  ): Promise<boolean> {
    const { organizationId, ...rest } = found;
    const id = uuidv7();
    const payload: Struggling = { strugglingId: id, ...rest };
    if (
      !(await this.insert(
        id,
        organizationId,
        'struggling',
        `${found.skillName}@${found.skillVersion}`,
        found.windowStart,
        payload,
      ))
    ) {
      return false;
    }
    await this.events.emit({
      eventType: 'skill-version.struggling',
      aggregateId: id,
      aggregateVersion: 1,
      organizationId,
      projectId: null,
      payload,
    });
    return true;
  }

  private async insert(
    id: string,
    organizationId: string,
    kind: SkillSignalEntity['kind'],
    subject: string,
    windowStart: string,
    payload: Opportunity | Struggling,
  ): Promise<boolean> {
    const result = await this.signals
      .createQueryBuilder()
      .insert()
      .values({
        id,
        organizationId,
        kind,
        subject,
        windowStart,
        // A plain JSON object; TypeORM's partial entity type can't take a Record.
        payload: payload as never,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return (result.raw as unknown[]).length > 0;
  }
}

/** The value most often in `values` (the first of those tied). */
function mostCommon(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = values[0];
  for (const [value, count] of counts) {
    if (count > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}

import { Injectable, Logger } from '@nestjs/common';

import {
  AgoraEvents,
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type KriterionEvents,
  type SkillSignalDeclined,
} from '@agora/core';
import { SkillsService } from '@agora/skills';

import {
  SkillExtractionsService,
  type SignalOutcome,
} from './skill-extractions.service.js';

/** Kriterion's signals Agora may start extractions from. */
export const SIGNAL_SUBSCRIPTIONS = [
  'skill-opportunity.detected',
  'skill-version.struggling',
  'suite.created-from-tasks',
  'suite.create-from-tasks-rejected',
] as const;

/** Why a signal started nothing that the organization may want to know: its settings. */
const DECLINED = new Set<SignalOutcome>([
  'not_configured',
  'not_taken',
  'weekly_limit',
]);

/**
 * Kriterion's skill signals (../../../../docs/skill-evolution.md, Signals):
 * an opportunity becomes an extraction of a new skill from its best tasks,
 * a struggling skill version an improvement of the skill from the tasks
 * that failed their first round, when the organization's settings take
 * them (`SkillExtractionsService.fromSignal`). Anything else is logged and
 * dropped: a signal is a suggestion, and the next window brings another.
 */
@Injectable()
export class SignalProgress {
  private readonly logger = new Logger(SignalProgress.name);

  constructor(
    private readonly extractions: SkillExtractionsService,
    private readonly skills: SkillsService,
    private readonly events: AgoraEvents,
  ) {}

  @OnDomainEvent('kriterion.skill-opportunity.detected')
  @Transactional()
  async onOpportunity(
    event: DomainEvent<KriterionEvents.SkillOpportunityDetected>,
  ): Promise<void> {
    const signal = event.payload;
    const organizationId = event.organizationId;
    if (!organizationId) return;
    const outcome = await this.extractions.fromSignal(organizationId, {
      reason: 'opportunity',
      agentId: signal.agentId,
      skillId: null,
      skillName: null,
      projectId: signal.projectId,
      taskIds: signal.taskIds,
      suiteTaskIds: signal.suiteTaskIds ?? [],
      suiteName: `Opportunity ${signal.windowStart}: template ${signal.taskTemplateId}`,
      note: [
        `Kriterion found an opportunity (${signal.opportunityId}): ${signal.outcomes} of this agent's tasks from task template ${signal.taskTemplateId} went well in four weeks (first round passed, not sent back, not rated bad), ${signal.withoutSkill} of them without reading any skill.`,
        'The evidence is the best of those. Look for the way of working they share that a skill could teach; propose nothing if there is none.',
      ].join('\n'),
    });
    await this.settle(event, outcome, {
      signalId: signal.opportunityId,
      kind: 'opportunity',
      agentId: signal.agentId,
      skillName: null,
      skillVersion: null,
      projectId: signal.projectId,
    });
  }

  @OnDomainEvent('kriterion.skill-version.struggling')
  @Transactional()
  async onStruggling(
    event: DomainEvent<KriterionEvents.SkillVersionStruggling>,
  ): Promise<void> {
    const signal = event.payload;
    const organizationId = event.organizationId;
    if (!organizationId) return;
    const { hits, count } = signal.firstRoundPassRate;
    const settings = await this.extractions.settingsOf(organizationId);
    if (count === 0 || hits / count >= settings.strugglingBelow) {
      this.report(event, 'above_threshold');
      return;
    }
    const skill = await this.skills.byName(organizationId, signal.skillName);
    if (!skill || skill.status === 'archived') {
      this.report(event, 'skill_unavailable');
      return;
    }
    const outcome = await this.extractions.fromSignal(organizationId, {
      reason: 'struggling',
      agentId: signal.agentId,
      skillId: skill.id,
      skillName: skill.name,
      projectId: signal.projectId,
      taskIds: signal.taskIds,
      note: [
        `Kriterion found skill ${signal.skillName} version ${signal.skillVersion} struggling (${signal.strugglingId}): of ${count} tasks that read it in four weeks, ${hits} passed their first verification round.`,
        "That says the work it's read in goes badly, not that the skill causes it. The evidence is this agent's tasks that failed their first round: find what the skill gets wrong or leaves out, and propose its next version only if a change to it would help.",
      ].join('\n'),
    });
    await this.settle(event, outcome, {
      signalId: signal.strugglingId,
      kind: 'struggling',
      agentId: signal.agentId,
      skillName: signal.skillName,
      skillVersion: signal.skillVersion,
      projectId: signal.projectId,
    });
  }

  /** Kriterion made an opportunity's target suite (`suite.create-from-tasks`). */
  @OnDomainEvent('kriterion.suite.created-from-tasks')
  @Transactional()
  async onSuiteCreated(
    event: DomainEvent<KriterionEvents.SuiteCreatedFromTasks>,
  ): Promise<void> {
    if (!event.organizationId) return;
    await this.extractions.recordTargetSuite(
      event.organizationId,
      event.payload.idempotencyKey,
      event.payload.suiteId,
    );
  }

  /** No suite: the candidate is judged on the agent's regression suite alone. */
  @OnDomainEvent('kriterion.suite.create-from-tasks-rejected')
  onSuiteRejected(
    event: DomainEvent<KriterionEvents.SuiteCreateFromTasksRejected>,
  ): void {
    this.logger.warn(
      `suite.create-from-tasks ${event.payload.idempotencyKey} rejected: ${event.payload.code} ${event.payload.message}`,
    );
  }

  /** Logged; declined by the settings, announced (Kerykes tells the owners and admins). */
  private async settle(
    event: DomainEvent,
    outcome: SignalOutcome,
    signal: Omit<SkillSignalDeclined, 'reason'>,
  ): Promise<void> {
    this.report(event, outcome);
    if (!DECLINED.has(outcome) || !event.organizationId) return;
    await this.events.emit({
      eventType: 'skill-signal.declined',
      aggregateId: signal.signalId,
      aggregateVersion: 1,
      organizationId: event.organizationId,
      payload: {
        ...signal,
        reason: outcome as 'not_configured' | 'not_taken' | 'weekly_limit',
      },
    });
  }

  private report(event: DomainEvent, outcome: string): void {
    this.logger.log(
      `${event.eventType} ${event.aggregateId} in organization ${event.organizationId}: ${outcome}`,
    );
  }
}

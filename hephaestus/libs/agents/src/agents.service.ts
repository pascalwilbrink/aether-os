import {
  ServiceUnavailableException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  type AgoraEvents,
  type ApiTypes,
  type DomainEvent,
  OnDomainEvent,
  Transactional,
} from '@hephaestus/core';

import { AgentVersionsService } from './agent-versions.service.js';
import { AgentEntity } from './agent.entity.js';
import {
  AgentArchivedError,
  AgentNotCopiedYetError,
  AgentNotPublishedError,
  AgentVersionInvalidError,
} from './agent.errors.js';
import { AgentMapper } from './agent.mapper.js';

/**
 * Agents belong to Agora: Hephaestus keeps a copy of them and their
 * published versions from Agora's events (`agora.events`), to pin a
 * version on new tasks and to scope per-agent keys and budgets. Every
 * change is guarded by the agent's `version` (the events'
 * `aggregateVersion`), so a late or repeated event never moves it back.
 */
@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly agents: Repository<AgentEntity>,
    private readonly mapper: AgentMapper,
    private readonly versions: AgentVersionsService,
  ) {}

  /** 404 unless the organization has this agent (in the copy). */
  async assertExists(organizationId: string, agentId: string): Promise<void> {
    if (!(await this.agents.existsBy({ id: agentId, organizationId }))) {
      throw this.notFound(agentId);
    }
  }

  /** The agents' names, by ID (the organization's; others are left out). */
  async names(
    organizationId: string,
    agentIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (agentIds.length === 0) {
      return new Map();
    }
    const agents = await this.agents.find({
      where: { organizationId, id: In([...agentIds]) },
      select: { id: true, name: true },
    });
    return new Map(agents.map((agent) => [agent.id, agent.name]));
  }

  /**
   * The agent's published version, to pin a task to: 404 unless the agent
   * exists, `AGENT_ARCHIVED`, or `AGENT_NOT_PUBLISHED` without one (none
   * yet, or its latest deprecated).
   */
  async publishedVersion(
    organizationId: string,
    agentId: string,
  ): Promise<string> {
    const entity = await this.agents.findOneBy({ id: agentId, organizationId });
    if (!entity) {
      throw this.notFound(agentId);
    }
    if (entity.status !== 'active') {
      throw new AgentArchivedError(agentId);
    }
    // Its latest version may be deprecated with nothing published after it
    // (Agora's `…/deprecate`): kept for the tasks that pinned it, never
    // pinned again.
    if (
      !entity.latestVersionId ||
      !(await this.versions.isPublished(entity.latestVersionId))
    ) {
      throw new AgentNotPublishedError(agentId);
    }

    return entity.latestVersionId;
  }

  /**
   * The version a new task pins: the one named, if the agent has it
   * published or deprecated (Kriterion evaluates older ones), or with
   * `trials` (a platform service's task: Kriterion's evaluations) a draft
   * whose trial is open (../docs/skill-evolution.md, Trial versions), else
   * `AGENT_VERSION_INVALID`; without one, the published version
   * (`publishedVersion`). The agent must exist and be active either way.
   */
  async versionToPin(
    organizationId: string,
    agentId: string,
    versionId?: string | null,
    trials = false,
  ): Promise<string> {
    if (!versionId) {
      return this.publishedVersion(organizationId, agentId);
    }
    const entity = await this.agents.findOneBy({ id: agentId, organizationId });
    if (!entity) {
      throw this.notFound(agentId);
    }
    if (entity.status !== 'active') {
      throw new AgentArchivedError(agentId);
    }
    const pinnable = await this.versions.pinnable(
      organizationId,
      agentId,
      versionId,
      trials,
    );
    // A platform service's task may name a trial version whose event hasn't
    // arrived yet (Agora opened it a moment ago, ../docs/skill-evolution.md):
    // a 503, so a `task.create` command is tried again rather than refused.
    if (pinnable === 'unknown' && trials) {
      throw new ServiceUnavailableException(
        `Agent version ${versionId} isn't in Hephaestus's copy yet: try again.`,
      );
    }
    if (pinnable !== true) {
      throw new AgentVersionInvalidError(agentId, versionId);
    }
    return versionId;
  }

  /** Whether a version's runs get a sandbox (`runtime.sandboxRequired`; never a routine's). */
  async hasSandbox(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<boolean> {
    const version = await this.versions.findById(
      organizationId,
      agentId,
      versionId,
    );
    return (
      version.runtime.engine !== 'routine' &&
      version.runtime.sandboxRequired === true
    );
  }

  /**
   * The Claude Code routine a version runs on (../docs/routines.md), with
   * its owner; null for a version of Hephaestus's own runtime.
   */
  async routineOf(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<ApiTypes.AgentRoutineConfiguration | null> {
    const version = await this.versions.findById(
      organizationId,
      agentId,
      versionId,
    );
    return version.runtime.engine === 'routine'
      ? (version.runtime.routine ?? null)
      : null;
  }

  @OnDomainEvent('agora.agent.created')
  @Transactional()
  async onCreated(event: DomainEvent<AgoraEvents.AgentCreated>): Promise<void> {
    await this.agents
      .createQueryBuilder()
      .insert()
      .values(
        this.mapper.fromCreated(
          event.payload,
          organizationOf(event),
          event.aggregateVersion,
        ),
      )
      .orIgnore()
      .execute();
  }

  @OnDomainEvent('agora.agent.archived')
  @Transactional()
  async onArchived(
    event: DomainEvent<AgoraEvents.AgentArchived>,
  ): Promise<void> {
    const agent = await this.lockForEvent(event);
    if (agent) {
      agent.status = 'archived';
      await this.save(agent, event);
    }
  }

  /**
   * Stores the version (whole, from the event) and makes it the agent's
   * published one, unless a newer event got there first: then it's kept as
   * deprecated, for any task that pinned it.
   */
  @OnDomainEvent('agora.agent-version.published')
  @Transactional()
  async onVersionPublished(
    event: DomainEvent<AgoraEvents.AgentVersionPublished>,
  ): Promise<void> {
    const agent = await this.lockForEvent(event);
    await this.versions.store(
      event.payload.version,
      agent ? 'published' : 'deprecated',
    );
    if (agent) {
      agent.latestVersionId = event.payload.agentVersionId;
      await this.save(agent, event);
    }
  }

  /**
   * A draft Agora opened for evaluation: stored as a draft with its trial
   * open, or closed when a newer event about the agent got there first (a
   * later close or publish decides).
   */
  @OnDomainEvent('agora.agent-version.trial-opened')
  @Transactional()
  async onTrialOpened(
    event: DomainEvent<AgoraEvents.AgentVersionTrialOpened>,
  ): Promise<void> {
    const agent = await this.lockForEvent(event);
    await this.versions.storeTrial(event.payload.version, agent !== null);
    if (agent) {
      await this.save(agent, event);
    }
  }

  @OnDomainEvent('agora.agent-version.trial-closed')
  @Transactional()
  async onTrialClosed(
    event: DomainEvent<AgoraEvents.AgentVersionTrialClosed>,
  ): Promise<void> {
    const agent = await this.lockForEvent(event);
    if (agent) {
      await this.versions.closeTrial(event.payload.agentVersionId);
      await this.save(agent, event);
    }
  }

  @OnDomainEvent('agora.agent-version.deprecated')
  @Transactional()
  async onVersionDeprecated(
    event: DomainEvent<AgoraEvents.AgentVersionDeprecated>,
  ): Promise<void> {
    // Deprecated is final, so this applies even when it arrives late.
    await this.versions.deprecate(event.payload.agentVersionId);
    const agent = await this.lockForEvent(event);
    if (agent) {
      await this.save(agent, event);
    }
  }

  /**
   * The agent, locked, if the event is newer than the copy; null when it
   * isn't (applied already, or older). An agent the copy doesn't have yet
   * throws, so the consumer retries once `agent.created` is in.
   */
  private async lockForEvent(
    event: DomainEvent<{ agentId: string }>,
  ): Promise<AgentEntity | null> {
    const agent = await this.agents.findOne({
      where: {
        id: event.payload.agentId,
        organizationId: organizationOf(event),
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (!agent) {
      throw new AgentNotCopiedYetError(event.payload.agentId);
    }
    if (event.aggregateVersion <= agent.version) {
      return null;
    }

    return agent;
  }

  private async save(
    agent: AgentEntity,
    event: DomainEvent<unknown>,
  ): Promise<void> {
    agent.version = event.aggregateVersion;
    agent.updatedAt = event.occurredAt;
    await this.agents.save(agent);
  }

  private notFound(agentId: string): NotFoundException {
    return new NotFoundException(`Agent ${agentId} not found`);
  }
}

/** Agora's events always belong to an organization. */
function organizationOf(event: DomainEvent<unknown>): string {
  if (!event.organizationId) {
    throw new Error(`Agora event ${event.eventId} has no organization`);
  }
  return event.organizationId;
}

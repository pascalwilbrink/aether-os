import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  type AgoraEvents,
  type DomainEvent,
  OnDomainEvent,
  Transactional,
} from '@pylon/core';

import { AgentVersionEntity } from './agent-version.entity.js';
import { AgentEntity } from './agent.entity.js';

/** An event about an agent the copy doesn't have yet: the consumer retries it. */
export class AgentNotCopiedYetError extends Error {
  constructor(agentId: string) {
    super(`Agent ${agentId} isn't in Pylon's copy yet`);
    this.name = 'AgentNotCopiedYetError';
  }
}

/**
 * Agents belong to Agora: Pylon keeps a copy of which organization has
 * which agent, from Agora's events (`agora.events`), to scope agents' own
 * keys and budgets. Every change is guarded by the agent's `version` (the
 * events' `aggregateVersion`), so a late or repeated event never moves it
 * back. It also keeps each published version's policy set pin, for model
 * policy (`docs/policies.md`, Models). Pylon never calls Agora (Agora asks
 * Pylon about models).
 */
@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly agents: Repository<AgentEntity>,
    @InjectRepository(AgentVersionEntity)
    private readonly versions: Repository<AgentVersionEntity>,
  ) {}

  /**
   * The policy set version an agent version pins, from the copy: `known`
   * false for a version Pylon hasn't seen published (one from before Pylon
   * kept them; Agora doesn't announce versions again).
   */
  async pinOf(
    organizationId: string,
    agentVersionId: string,
  ): Promise<{ known: boolean; policySetVersionId: string | null }> {
    const version = await this.versions.findOneBy({
      id: agentVersionId,
      organizationId,
    });
    return {
      known: version !== null,
      policySetVersionId: version?.policySetVersionId ?? null,
    };
  }

  /** 404 unless the organization has this agent (archived ones included). */
  async assertExists(organizationId: string, agentId: string): Promise<void> {
    if (!(await this.agents.existsBy({ id: agentId, organizationId }))) {
      throw new NotFoundException(`Agent ${agentId} not found`);
    }
  }

  @OnDomainEvent('agora.agent.created')
  @Transactional()
  async onCreated(event: DomainEvent<AgoraEvents.AgentCreated>): Promise<void> {
    const at = new Date(event.occurredAt);
    await this.agents
      .createQueryBuilder()
      .insert()
      .values({
        id: event.payload.agentId,
        organizationId: organizationOf(event),
        status: 'active',
        version: event.aggregateVersion,
        createdAt: at,
        updatedAt: at,
      })
      .orIgnore()
      .execute();
  }

  /**
   * Versions never change: the first copy is the copy. A draft opened as a
   * trial (../docs/skill-evolution.md) is kept the same way, so model policy
   * applies its pin to its evaluation tasks' calls; `publishedAt` is then
   * when Pylon first heard of it.
   */
  @OnDomainEvent('agora.agent-version.published')
  @OnDomainEvent('agora.agent-version.trial-opened')
  @Transactional()
  async onVersionPublished(
    event: DomainEvent<
      AgoraEvents.AgentVersionPublished | AgoraEvents.AgentVersionTrialOpened
    >,
  ): Promise<void> {
    await this.versions
      .createQueryBuilder()
      .insert()
      .values({
        id: event.payload.agentVersionId,
        agentId: event.payload.agentId,
        organizationId: organizationOf(event),
        policySetVersionId: event.payload.policySetVersionId ?? null,
        publishedAt: new Date(event.occurredAt),
      })
      .orIgnore()
      .execute();
  }

  @OnDomainEvent('agora.agent.archived')
  @Transactional()
  async onArchived(
    event: DomainEvent<AgoraEvents.AgentArchived>,
  ): Promise<void> {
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
      return;
    }
    agent.status = 'archived';
    agent.version = event.aggregateVersion;
    agent.updatedAt = new Date(event.occurredAt);
    await this.agents.save(agent);
  }
}

/** Agora's events always belong to an organization. */
function organizationOf(event: DomainEvent<unknown>): string {
  if (!event.organizationId) {
    throw new Error(`Agora event ${event.eventId} has no organization`);
  }
  return event.organizationId;
}

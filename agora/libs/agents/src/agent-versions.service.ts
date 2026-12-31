import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  AccessControl,
  AgoraEvents,
  type ApiTypes,
  findPage,
  isUniqueViolation,
  mapPage,
  type Page,
  type PageRequest,
  Transactional,
  assertIfMatch,
} from '@agora/core';
import { SkillsService } from '@agora/skills';

import { AgentVersionChecker } from './agent-version-checker.js';
import { nextAgentVersionStatus } from './agent-transitions.js';
import { AgentVersionEntity } from './agent-version.entity.js';
import { AgentVersionMapper } from './agent-version.mapper.js';
import { routineProblems } from './agent-routine.js';
import {
  AgentVersionChoiceError,
  AgentVersionConflictError,
  AgentVersionNotTrialableError,
  InvalidAgentVersionTransitionError,
} from './agent.errors.js';
import { AgentsService, type AnnouncedAgent } from './agents.service.js';
import type { AgentVersionResponse } from './dto/agent-version.response.js';
import type { CreateAgentVersionRequest } from './dto/create-agent-version.request.js';

/**
 * Immutable agent versions. Numbering and publishing lock the agent row
 * (`AgentsService.lockForVersionChange`), so concurrent requests for one
 * agent take turns: numbers are gapless and only one version is published.
 */
@Injectable()
export class AgentVersionsService {
  constructor(
    @InjectRepository(AgentVersionEntity)
    private readonly versions: Repository<AgentVersionEntity>,
    private readonly mapper: AgentVersionMapper,
    private readonly agents: AgentsService,
    private readonly access: AccessControl,
    private readonly checker: AgentVersionChecker,
    private readonly skills: SkillsService,
    private readonly events: AgoraEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    agentId: string,
    dto: CreateAgentVersionRequest,
  ): Promise<AgentVersionResponse> {
    const agent = await this.agents.lockForVersionChange(
      organizationId,
      agentId,
    );
    assertIfMatch(agent.version, `Agent ${agentId}`);
    const principal = this.access.principal();
    const problems = routineProblems(dto, principal);
    if (problems.length > 0) {
      throw new AgentVersionChoiceError(
        problems.join(' '),
        'AGENT_RUNTIME_INVALID',
      );
    }
    // Its skills are Agora's own; its model Pylon's, its tools and sandbox
    // Hephaestus's and its policy pin Themis's. A routine's model is the
    // routine's own and it has no tools or skills (docs/routines.md): only
    // its pin and its checks' sandbox are asked about.
    const routine = dto.runtime.engine === 'routine';
    if (!routine) {
      await this.skills.assertChoosable(organizationId, dto.skills);
    }
    await this.checker.assertChoosable(organizationId, {
      ...dto,
      agentId,
      ...(routine ? { routine } : {}),
    });

    const current = await this.versions.maximum('version', { agentId });
    const entity = this.mapper.toEntity(
      dto,
      { organizationId, agentId },
      (current ?? 0) + 1,
      principal.sub,
      new Date(),
    );
    try {
      // TypeORM's insert types don't take jsonb columns typed as interfaces.
      await this.versions.insert(
        entity as Parameters<Repository<AgentVersionEntity>['insert']>[0],
      );
    } catch (error) {
      // Can't happen while the agent is locked; the constraint is the backstop.
      if (isUniqueViolation(error)) {
        throw new AgentVersionConflictError(agentId, entity.version);
      }
      throw error;
    }

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    agentId: string,
    page: PageRequest,
  ): Promise<Page<AgentVersionResponse>> {
    // 404 for an unknown agent rather than an empty page.
    await this.agents.assertExists(organizationId, agentId);

    const entities = await findPage(
      this.versions,
      { where: { agentId }, sortBy: 'version', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersionResponse> {
    await this.agents.assertExists(organizationId, agentId);

    return this.mapper.toResponse(await this.load(agentId, versionId));
  }

  /**
   * Publishes a draft and deprecates the previously published version, in
   * one transaction. Publishing the published version returns it unchanged.
   */
  @Transactional()
  async publish(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersionResponse> {
    const { latestVersionId } = await this.agents.lockForVersionChange(
      organizationId,
      agentId,
    );
    const version = await this.load(agentId, versionId, true);
    if (version.status === 'published') {
      return this.mapper.toResponse(version);
    }

    // A candidate's trial version runs a revision no one approved yet.
    if (version.skills.some((skill) => skill.candidate)) {
      throw new AgentVersionChoiceError(
        `Agent version ${version.id} is a skill candidate's trial: approve the candidate instead.`,
        'SKILL_INVALID',
      );
    }
    const next = nextAgentVersionStatus(version.status, 'publish');
    if (!next) {
      throw new InvalidAgentVersionTransitionError(
        version.id,
        version.status,
        'published',
      );
    }
    const now = new Date();

    // Only one version is live at a time: retire the one being replaced
    // (none when it was deprecated on its own, `deprecate`).
    let replaced = false;
    if (latestVersionId) {
      const previous = await this.load(agentId, latestVersionId, true);
      const deprecated = nextAgentVersionStatus(previous.status, 'deprecate');
      if (deprecated) {
        previous.status = deprecated;
        await this.versions.save(previous);
        replaced = true;
      }
    }

    version.status = next;
    version.publishedAt = now;
    // Published, it's no longer a trial: Hephaestus takes the published
    // event over its trial copy, so no trial-closed event is needed.
    if (version.trialOpenedAt && !version.trialClosedAt) {
      version.trialClosedAt = now;
    }
    await this.versions.save(version);

    // The events Hephaestus keeps its copy from, in this transaction: the
    // whole version (it never changes), then the one it replaced.
    const response = this.mapper.toResponse(version);
    await this.events.emit({
      eventType: 'agent-version.published',
      aggregateId: agentId,
      aggregateVersion: await this.agents.recordVersionChange(
        organizationId,
        agentId,
        version.id,
      ),
      organizationId,
      payload: {
        agentId,
        agentVersionId: version.id,
        policySetVersionId: version.policySetVersionId,
        previousVersionId: latestVersionId,
        version: response,
      },
    });
    if (latestVersionId && replaced) {
      await this.events.emit({
        eventType: 'agent-version.deprecated',
        aggregateId: agentId,
        aggregateVersion: await this.agents.recordVersionChange(
          organizationId,
          agentId,
        ),
        organizationId,
        payload: { agentId, agentVersionId: latestVersionId },
      });
    }

    return response;
  }

  /**
   * Deprecates the published version without publishing another, so the
   * agent has none published (Hephaestus's copy then runs it only for the
   * tasks that pinned it). A deprecated version is returned unchanged; a
   * draft is an invalid transition.
   */
  @Transactional()
  async deprecate(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersionResponse> {
    const { latestVersionId } = await this.agents.lockForVersionChange(
      organizationId,
      agentId,
    );
    const version = await this.load(agentId, versionId, true);
    if (version.status === 'deprecated') {
      return this.mapper.toResponse(version);
    }
    const next = nextAgentVersionStatus(version.status, 'deprecate');
    if (!next) {
      throw new InvalidAgentVersionTransitionError(
        version.id,
        version.status,
        'deprecated',
      );
    }
    version.status = next;
    await this.versions.save(version);

    await this.events.emit({
      eventType: 'agent-version.deprecated',
      aggregateId: agentId,
      // The agent's published version is none now (`latestVersionId`).
      aggregateVersion: await this.agents.recordVersionChange(
        organizationId,
        agentId,
        latestVersionId === version.id ? null : undefined,
      ),
      organizationId,
      payload: { agentId, agentVersionId: version.id },
    });

    return this.mapper.toResponse(version);
  }

  /**
   * Opens a draft for evaluation (../docs/skill-evolution.md, Trial
   * versions): Hephaestus's copy takes the whole version as a trial, which
   * only Kriterion's evaluation tasks may run. An open trial is returned
   * unchanged; a closed one opens again. Only drafts of active agents.
   */
  @Transactional()
  async openTrial(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersionResponse> {
    await this.agents.lockForVersionChange(organizationId, agentId);
    const version = await this.load(agentId, versionId, true);
    if (version.status !== 'draft') {
      throw new AgentVersionNotTrialableError(version.id, version.status);
    }
    if (version.trialOpenedAt && !version.trialClosedAt) {
      return this.mapper.toResponse(version);
    }
    version.trialOpenedBy = this.access.principal().sub;
    version.trialOpenedAt = new Date();
    version.trialClosedAt = null;
    await this.versions.save(version);

    const response = this.mapper.toResponse(version);
    await this.events.emit({
      eventType: 'agent-version.trial-opened',
      aggregateId: agentId,
      aggregateVersion: await this.agents.recordVersionChange(
        organizationId,
        agentId,
      ),
      organizationId,
      payload: {
        agentId,
        agentVersionId: version.id,
        policySetVersionId: version.policySetVersionId,
        version: response,
      },
    });
    return response;
  }

  /**
   * Ends a draft's trial: Hephaestus refuses new tasks naming it. Idempotent,
   * and a version that never had a trial (or was published) is returned as
   * it is. An archived agent's trial needn't close: Hephaestus runs nothing
   * of an archived agent.
   */
  @Transactional()
  async closeTrial(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersionResponse> {
    // The agent's row first, as every change to its versions locks it.
    await this.agents.lockForVersionChange(organizationId, agentId);
    const version = await this.load(agentId, versionId, true);
    if (!version.trialOpenedAt || version.trialClosedAt) {
      return this.mapper.toResponse(version);
    }
    version.trialClosedAt = new Date();
    await this.versions.save(version);
    await this.events.emit({
      eventType: 'agent-version.trial-closed',
      aggregateId: agentId,
      aggregateVersion: await this.agents.recordVersionChange(
        organizationId,
        agentId,
      ),
      organizationId,
      payload: { agentId, agentVersionId: version.id },
    });
    return this.mapper.toResponse(version);
  }

  /**
   * A new draft of an agent made by Agora itself
   * (../docs/skill-evolution.md): the agent's published version with other
   * skills, by `skills(current)`; nothing else is checked again (the
   * published version was). Its number is the agent's next one. Drafts
   * publish no event. For a candidate's trial version and the drafts an
   * approved candidate leaves for people to publish.
   */
  @Transactional()
  async createDerived(
    organizationId: string,
    agentId: string,
    skills: (
      current: ApiTypes.AgentSkillConfiguration[],
    ) => ApiTypes.AgentSkillConfiguration[],
  ): Promise<AgentVersionEntity> {
    const { latestVersionId } = await this.agents.lockForVersionChange(
      organizationId,
      agentId,
    );
    if (!latestVersionId) {
      throw new AgentVersionChoiceError(
        `Agent ${agentId} has no published version.`,
        'SKILL_CANDIDATE_INVALID',
      );
    }
    const from = await this.load(agentId, latestVersionId);
    const current = await this.versions.maximum('version', { agentId });
    const entity = this.mapper.toEntity(
      {
        instructions: from.instructions,
        model: from.model,
        capabilities: from.capabilities,
        tools: from.tools,
        skills: skills(from.skills),
        runtime: from.runtime,
        policySetVersionId: from.policySetVersionId,
      },
      { organizationId, agentId },
      (current ?? 0) + 1,
      this.access.principal().sub,
      new Date(),
    );
    await this.versions.insert(
      entity as Parameters<Repository<AgentVersionEntity>['insert']>[0],
    );
    return entity;
  }

  /**
   * The active agents' published versions that pin a skill's version
   * (enabled or not), for drafts with its next one.
   */
  async publishedPinning(
    organizationId: string,
    name: string,
    version: number,
  ): Promise<{ agentId: string; agentVersionId: string }[]> {
    const rows = await this.versions
      .createQueryBuilder('version')
      .innerJoin('agents', 'agent', 'agent.id = version.agent_id')
      .where('version.organization_id = :organizationId', { organizationId })
      .andWhere("version.status = 'published'")
      .andWhere("agent.status = 'active'")
      .andWhere('version.skills @> :pin::jsonb', {
        pin: JSON.stringify([{ name, version: String(version) }]),
      })
      .orderBy('version.agent_id')
      .getMany();
    return rows.map((row) => ({
      agentId: row.agentId,
      agentVersionId: row.id,
    }));
  }

  /**
   * Closes a trial whatever its agent's state (a candidate's decision): an
   * archived agent's runs nothing anyway. Idempotent.
   */
  @Transactional()
  async closeTrialOf(organizationId: string, versionId: string): Promise<void> {
    const version = await this.versions.findOne({
      where: { id: versionId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!version?.trialOpenedAt || version.trialClosedAt) {
      return;
    }
    version.trialClosedAt = new Date();
    await this.versions.save(version);
    await this.events.emit({
      eventType: 'agent-version.trial-closed',
      aggregateId: version.agentId,
      aggregateVersion: await this.agents.recordVersionChange(
        organizationId,
        version.agentId,
      ),
      organizationId,
      payload: { agentId: version.agentId, agentVersionId: version.id },
    });
  }

  /**
   * The backfill (`POST /v1/agents/announce`): every agent's events again,
   * now with its published and deprecated versions in between (`replay`),
   * so a service that keeps a copy of them (Hephaestus's versions, Pylon's
   * pins) gets the ones it missed. How many agents were published.
   */
  announce(): Promise<number> {
    return this.agents.announce((agent) => this.replay(agent));
  }

  /**
   * An agent's versions, replayed (`agent-version.published`, with the
   * whole version and its pin): every one that was published, except the
   * agent's latest, at `aggregateVersion` 1, which no copy takes as newer,
   * so consumers keep it as deprecated (Hephaestus) or only its pin
   * (Pylon); then the latest at the agent's version, or the one before it
   * for an archived agent (whose `agent.archived` follows at its version),
   * and `agent-version.deprecated` after it if it's deprecated. A consumer
   * already up to date takes none of it as newer and changes nothing but
   * what it lacked.
   */
  private async replay(agent: AnnouncedAgent): Promise<void> {
    const versions = await this.versions.find({
      where: { agentId: agent.id, status: In(['published', 'deprecated']) },
      order: { publishedAt: 'ASC', version: 'ASC' },
    });
    const latest = versions.find((v) => v.id === agent.latestVersionId);
    for (const version of versions) {
      if (version === latest) continue;
      await this.events.emit({
        eventType: 'agent-version.published',
        aggregateId: agent.id,
        aggregateVersion: 1,
        organizationId: agent.organizationId,
        payload: this.publishedPayload(version, null),
      });
    }
    if (!latest) {
      return;
    }
    const at = agent.archived ? agent.version - 1 : agent.version;
    await this.events.emit({
      eventType: 'agent-version.published',
      aggregateId: agent.id,
      aggregateVersion: at,
      organizationId: agent.organizationId,
      payload: this.publishedPayload(latest, null),
    });
    if (latest.status === 'deprecated') {
      await this.events.emit({
        eventType: 'agent-version.deprecated',
        aggregateId: agent.id,
        aggregateVersion: at,
        organizationId: agent.organizationId,
        payload: { agentId: agent.id, agentVersionId: latest.id },
      });
    }
  }

  private publishedPayload(
    version: AgentVersionEntity,
    previousVersionId: string | null,
  ) {
    return {
      agentId: version.agentId,
      agentVersionId: version.id,
      policySetVersionId: version.policySetVersionId,
      previousVersionId,
      version: this.mapper.toResponse(version),
    };
  }

  /** Scoped to the agent: another agent's version is a 404. */
  private async load(
    agentId: string,
    versionId: string,
    forUpdate = false,
  ): Promise<AgentVersionEntity> {
    const entity = await this.versions.findOne({
      where: { id: versionId, agentId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Agent version ${versionId} not found`);
    }

    return entity;
  }
}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Raw, type Repository } from 'typeorm';

import {
  assertIfMatch,
  OnDomainEvent,
  PolisEvents,
  Transactional,
  ValidationProblemException,
  type DomainEvent,
  type PolisEventPayloads,
} from '@polis/core';
import { DepartmentsService } from '@polis/departments';
import { OrganizationsService } from '@polis/organizations';
import { PersonsService } from '@polis/persons';
import { TeamsService } from '@polis/teams';

import { AgentPlacementEntity } from './agent-placement.entity.js';
import {
  AgentPlacementMapper,
  samePlacement,
} from './agent-placement.mapper.js';
import type { AgentPlacementResponse } from './dto/agent-placement.response.js';
import type { UpdateAgentPlacementRequest } from './dto/update-agent-placement.request.js';

/**
 * Where Agora's agents sit in an organization. Polis keeps the agent's ID
 * only and doesn't check it: agents are Agora's, which asks Polis, not the
 * other way round. Joining a department or team needs it active; staying in
 * one that was archived since is fine.
 */
@Injectable()
export class AgentPlacementsService {
  constructor(
    @InjectRepository(AgentPlacementEntity)
    private readonly placements: Repository<AgentPlacementEntity>,
    private readonly mapper: AgentPlacementMapper,
    private readonly organizations: OrganizationsService,
    private readonly departments: DepartmentsService,
    private readonly teams: TeamsService,
    private readonly persons: PersonsService,
    private readonly events: PolisEvents,
  ) {}

  async find(
    organizationId: string,
    agentId: string,
  ): Promise<AgentPlacementResponse> {
    await this.organizations.assertExists(organizationId);
    const entity = await this.placements.findOneBy({ organizationId, agentId });
    return this.mapper.toResponse(
      entity ?? this.mapper.empty(organizationId, agentId),
    );
  }

  /** PUT: the whole placement; unchanged → no new version, no event. */
  @Transactional()
  async update(
    organizationId: string,
    agentId: string,
    dto: UpdateAgentPlacementRequest,
  ): Promise<AgentPlacementResponse> {
    await this.organizations.assertAcceptsWrites(organizationId);
    const entity = await this.lock(organizationId, agentId);
    assertIfMatch(entity.version, `The placement of agent ${agentId}`);
    const wanted = this.mapper.toFields(dto);
    const blank = wanted.responsibilities.findIndex((r) => !r.description);
    if (blank >= 0) {
      throw new ValidationProblemException([
        {
          pointer: `/responsibilities/${blank}/description`,
          parameter: null,
          code: 'INVALID',
          detail: 'Say what the responsibility is.',
        },
      ]);
    }
    if (samePlacement(entity, wanted)) {
      return this.mapper.toResponse(entity);
    }

    if (wanted.departmentId && wanted.departmentId !== entity.departmentId) {
      await this.departments.assertActive(organizationId, wanted.departmentId);
    }
    for (const teamId of wanted.teamIds) {
      if (!entity.teamIds.includes(teamId)) {
        await this.teams.assertActive(organizationId, teamId);
      }
    }
    const owners = new Set(
      wanted.responsibilities.flatMap((r) => r.ownerPersonId ?? []),
    );
    for (const personId of [...owners].sort()) {
      await this.persons.assertExists(organizationId, personId);
    }

    Object.assign(entity, wanted);
    await this.save(entity);
    return this.mapper.toResponse(entity);
  }

  /** A deleted person's responsibilities stay with the agent, without an owner. */
  @OnDomainEvent('polis.person.deleted')
  async onPersonDeleted(
    event: DomainEvent<PolisEventPayloads['person.deleted']>,
  ): Promise<void> {
    const { personId } = event.payload;
    const entities = await this.placements.find({
      where: {
        organizationId: event.organizationId!,
        responsibilities: Raw((column) => `${column} @> :owned::jsonb`, {
          owned: JSON.stringify([{ ownerPersonId: personId }]),
        }),
      },
      order: { agentId: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    for (const entity of entities) {
      entity.responsibilities = entity.responsibilities.map((r) =>
        r.ownerPersonId === personId ? { ...r, ownerPersonId: null } : r,
      );
      await this.save(entity);
    }
  }

  /** The placement, locked; made (empty, version 0) first when there is none, so first changes take turns too. */
  private async lock(
    organizationId: string,
    agentId: string,
  ): Promise<AgentPlacementEntity> {
    await this.placements
      .createQueryBuilder()
      .insert()
      .values(this.mapper.empty(organizationId, agentId))
      .orIgnore()
      .execute();
    return this.placements.findOneOrFail({
      where: { organizationId, agentId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async save(entity: AgentPlacementEntity): Promise<void> {
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.placements.save(entity);
    await this.events.emit({
      eventType: 'agent-placement.changed',
      aggregateId: entity.agentId,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        agentId: entity.agentId,
        departmentId: entity.departmentId,
        teamIds: entity.teamIds,
      },
    });
  }
}

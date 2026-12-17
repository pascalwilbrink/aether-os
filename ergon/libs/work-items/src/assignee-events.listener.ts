import { Injectable } from '@nestjs/common';

import { AssigneeDirectory, organizationOf } from '@ergon/assignees';
import {
  OnDomainEvent,
  Transactional,
  type AgoraEvents,
  type DomainEvent,
  type PolisEvents,
} from '@ergon/core';

import { WorkAssignmentsService } from './work-assignments.service.js';

/**
 * Keeps the persons, agents and councils work can be assigned to in step
 * with Polis and Agora, and ends the assignments of a person who was
 * deleted, or a team, agent or council that was archived (in the same
 * transaction as the copy; teams have no copy, Polis is asked).
 */
@Injectable()
export class AssigneeEventsListener {
  constructor(
    private readonly directory: AssigneeDirectory,
    private readonly assignments: WorkAssignmentsService,
  ) {}

  @OnDomainEvent('polis.person.created')
  @Transactional()
  async onPersonCreated(
    event: DomainEvent<PolisEvents.PersonCreated>,
  ): Promise<void> {
    await this.directory.recordPerson(event);
  }

  @OnDomainEvent('polis.person.updated')
  @Transactional()
  async onPersonUpdated(
    event: DomainEvent<PolisEvents.PersonUpdated>,
  ): Promise<void> {
    await this.directory.recordPerson(event);
  }

  @OnDomainEvent('polis.person.deleted')
  @Transactional()
  async onPersonDeleted(
    event: DomainEvent<PolisEvents.PersonDeleted>,
  ): Promise<void> {
    if (await this.directory.deletePerson(event)) {
      await this.assignments.endAllFor(
        organizationOf(event),
        'person',
        event.payload.personId,
        'Person deleted',
      );
    }
  }

  @OnDomainEvent('polis.team.archived')
  @Transactional()
  async onTeamArchived(
    event: DomainEvent<PolisEvents.TeamArchived>,
  ): Promise<void> {
    await this.assignments.endAllFor(
      organizationOf(event),
      'team',
      event.payload.teamId,
      'Team archived',
    );
  }

  @OnDomainEvent('agora.council.created')
  @Transactional()
  async onCouncilCreated(
    event: DomainEvent<AgoraEvents.CouncilCreated>,
  ): Promise<void> {
    await this.directory.recordCouncil(event);
  }

  @OnDomainEvent('agora.council.archived')
  @Transactional()
  async onCouncilArchived(
    event: DomainEvent<AgoraEvents.CouncilArchived>,
  ): Promise<void> {
    if (await this.directory.archiveCouncil(event)) {
      await this.assignments.endAllFor(
        organizationOf(event),
        'council',
        event.payload.councilId,
        'Council archived',
      );
    }
  }

  @OnDomainEvent('agora.agent.created')
  @Transactional()
  async onAgentCreated(
    event: DomainEvent<AgoraEvents.AgentCreated>,
  ): Promise<void> {
    await this.directory.recordAgent(event);
  }

  @OnDomainEvent('agora.agent.archived')
  @Transactional()
  async onAgentArchived(
    event: DomainEvent<AgoraEvents.AgentArchived>,
  ): Promise<void> {
    if (await this.directory.archiveAgent(event)) {
      await this.assignments.endAllFor(
        organizationOf(event),
        'agent',
        event.payload.agentId,
        'Agent archived',
      );
    }
  }
}

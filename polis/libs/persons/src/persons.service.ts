import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Not, type Repository } from 'typeorm';

import {
  currentPrincipal,
  findPage,
  isUniqueViolation,
  OnDomainEvent,
  PolisEvents,
  Transactional,
  type DomainEvent,
  type Page,
  type PageRequest,
  type PolisEventPayloads,
  assertIfMatch,
  ValidationProblemException,
} from '@polis/core';
import { OrganizationsService } from '@polis/organizations';
import {
  UsersService,
  type UserDeletion,
  type UserSnapshot,
} from '@polis/users';

import type { InvitationRequest } from './dto/invitation.request.js';
import type { InvitationResponse } from './dto/invitation.response.js';
import type { PersonRequest } from './dto/person.request.js';
import type { PersonResponse } from './dto/person.response.js';
import { PersonDepartmentsService } from './person-departments.service.js';
import { PersonEntity } from './person.entity.js';
import { PersonEmailTakenError } from './person.errors.js';
import { PersonMapper, personFields } from './person.mapper.js';
import { PersonInvitationsService } from './person-invitations.service.js';

/**
 * The people of an organization: their name, email address, description,
 * role (job title) and gender, the departments they're in, and the Pistis
 * user they are. A person and a user are linked one to one, by email
 * address: when exactly one user has the person's address and no other
 * person of the organization is linked to that user, on creation, on a new
 * address, or when such a user is created later (Pistis's `user.created`).
 * Persons grant nothing; roles stay on memberships, which an invitation
 * of the person grants once they're linked (`PersonInvitationsService`).
 */
/** How many persons one transaction of `announce` publishes. */
const ANNOUNCE_BATCH = 500;

@Injectable()
export class PersonsService {
  constructor(
    @InjectRepository(PersonEntity)
    private readonly persons: Repository<PersonEntity>,
    private readonly mapper: PersonMapper,
    private readonly organizations: OrganizationsService,
    private readonly departments: PersonDepartmentsService,
    private readonly users: UsersService,
    private readonly events: PolisEvents,
    private readonly invitations: PersonInvitationsService,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    dto: PersonRequest,
  ): Promise<PersonResponse> {
    await this.organizations.assertAcceptsWrites(organizationId);
    const entity = this.mapper.toEntity(
      dto,
      organizationId,
      callerSub(),
      new Date(),
    );
    entity.userId = await this.userFor(organizationId, entity.email, entity.id);
    try {
      await this.persons.insert(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new PersonEmailTakenError(entity.email);
      }
      throw error;
    }
    const { departmentIds } = await this.departments.set(
      organizationId,
      entity.id,
      dto.departmentIds ?? [],
    );
    await this.emitChanged('person.created', entity, departmentIds);
    const invitation = dto.invitation
      ? await this.invitations.invite(entity, dto.invitation)
      : null;

    return this.mapper.toResponse(
      entity,
      departmentIds,
      invitation && {
        id: invitation.id,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
      },
    );
  }

  async list(
    organizationId: string,
    query: PageRequest & { departmentId?: string; userId?: string },
  ): Promise<Page<PersonResponse>> {
    await this.organizations.assertExists(organizationId);
    const { departmentId, userId, ...page } = query;
    let inDepartment: string[] | undefined;
    if (departmentId) {
      inDepartment = await this.departments.personIdsIn(
        organizationId,
        departmentId,
      );
      if (inDepartment.length === 0) {
        return { items: [], nextCursor: null };
      }
    }
    const entities = await findPage(
      this.persons,
      {
        where: {
          organizationId,
          ...(userId ? { userId } : {}),
          ...(inDepartment ? { id: inDepartment } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    const ids = entities.items.map((entity) => entity.id);
    const departments = await this.departments.of(ids);
    const invitations = await this.invitations.summaries(ids);

    return {
      items: entities.items.map((entity) =>
        this.mapper.toResponse(
          entity,
          departments.get(entity.id) ?? [],
          invitations.get(entity.id) ?? null,
        ),
      ),
      nextCursor: entities.nextCursor,
    };
  }

  async findById(
    organizationId: string,
    personId: string,
  ): Promise<PersonResponse> {
    await this.organizations.assertExists(organizationId);
    return this.response(await this.load(organizationId, personId));
  }

  /**
   * For putting a person somewhere (a team): 404 unless they're a person of
   * the organization. Locks the row (shared) until the transaction ends, so
   * they can't be deleted halfway.
   */
  @Transactional()
  async assertExists(organizationId: string, personId: string): Promise<void> {
    const entity = await this.persons.findOne({
      where: { id: personId, organizationId },
      lock: { mode: 'pessimistic_read' },
    });
    if (!entity) {
      throw new NotFoundException(`Person ${personId} not found`);
    }
  }

  /**
   * PUT: every field and the departments. A new email address links the
   * person anew. Unchanged → no new version, no event.
   */
  @Transactional()
  async update(
    organizationId: string,
    personId: string,
    dto: PersonRequest,
  ): Promise<PersonResponse> {
    await this.organizations.assertAcceptsWrites(organizationId);
    if (dto.invitation) {
      throw new ValidationProblemException([
        {
          pointer: '/invitation',
          parameter: null,
          code: 'INVALID',
          detail:
            'Only for creating a person: invite with POST …/persons/{personId}/invitation.',
        },
      ]);
    }
    const entity = await this.load(organizationId, personId, true);
    assertIfMatch(entity.version, `Person ${personId}`);
    const fields = personFields(dto);
    const fieldsChanged = (Object.keys(fields) as (keyof typeof fields)[]).some(
      (key) => entity[key] !== fields[key],
    );
    if (fields.email !== entity.email) {
      entity.userId = await this.userFor(
        organizationId,
        fields.email,
        entity.id,
      );
    }
    Object.assign(entity, fields);
    const { departmentIds, changed } = await this.departments.set(
      organizationId,
      entity.id,
      dto.departmentIds ?? [],
    );
    if (!fieldsChanged && !changed) {
      return this.withInvitation(entity, departmentIds);
    }
    entity.updatedAt = new Date();
    entity.version += 1;
    try {
      await this.persons.save(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new PersonEmailTakenError(entity.email);
      }
      throw error;
    }
    await this.emitChanged('person.updated', entity, departmentIds);
    await this.invitations.applyFor(entity);

    return this.withInvitation(entity, departmentIds);
  }

  /** Invites the person (`../docs/invitations.md`); applied at once when it can be. */
  @Transactional()
  async invite(
    organizationId: string,
    personId: string,
    dto: InvitationRequest,
  ): Promise<InvitationResponse> {
    await this.organizations.assertAcceptsWrites(organizationId);
    const entity = await this.load(organizationId, personId, true);
    return this.invitations.invite(entity, dto);
  }

  /** The person's current or last invitation. */
  async invitation(
    organizationId: string,
    personId: string,
  ): Promise<InvitationResponse> {
    await this.organizations.assertExists(organizationId);
    return this.invitations.current(await this.load(organizationId, personId));
  }

  @Transactional()
  async revokeInvitation(
    organizationId: string,
    personId: string,
  ): Promise<InvitationResponse> {
    await this.organizations.assertAcceptsWrites(organizationId);
    const entity = await this.load(organizationId, personId, true);
    return this.invitations.revoke(entity);
  }

  /**
   * An owner stopped requiring verified addresses: the organization's
   * pending invitations whose persons are linked apply now, in the same
   * transaction as the change.
   */
  @OnDomainEvent('polis.organization-settings.updated')
  async onSettingsUpdated(
    event: DomainEvent<PolisEventPayloads['organization-settings.updated']>,
  ): Promise<void> {
    if (event.payload.invitations.requireVerifiedEmail) {
      return;
    }
    const personIds = await this.invitations.pendingPersonIds(
      event.payload.organizationId,
    );
    if (personIds.length === 0) {
      return;
    }
    const linked = await this.persons.find({
      where: {
        id: In(personIds),
        organizationId: event.payload.organizationId,
        userId: Not(IsNull()),
      },
      lock: { mode: 'pessimistic_write' },
    });
    for (const entity of linked) {
      await this.invitations.applyFor(entity);
    }
  }

  @Transactional()
  async delete(organizationId: string, personId: string): Promise<void> {
    await this.organizations.assertAcceptsWrites(organizationId);
    const entity = await this.load(organizationId, personId, true);
    assertIfMatch(entity.version, `Person ${personId}`);
    const version = entity.version + 1;
    await this.departments.removeAll(entity.id);
    await this.persons.delete({ id: entity.id });
    await this.events.emit({
      eventType: 'person.deleted',
      aggregateId: personId,
      aggregateVersion: version,
      organizationId,
      payload: { personId },
    });
  }

  /**
   * Keeps persons linked to the user with their email address as Pistis's
   * users come and change (`user.created`, `.updated`; `.disabled` and
   * `.enabled` change no address, and leave links as they are). The user is
   * recorded first (`UsersService.record`), so this sees them as the event
   * has them whichever handler runs first.
   */
  @OnDomainEvent('pistis.user.created')
  onUserCreated(event: DomainEvent<UserSnapshot>): Promise<void> {
    return this.onUserChanged(event);
  }

  @OnDomainEvent('pistis.user.updated')
  onUserUpdated(event: DomainEvent<UserSnapshot>): Promise<void> {
    return this.onUserChanged(event);
  }

  @OnDomainEvent('pistis.user.disabled')
  onUserDisabled(event: DomainEvent<UserSnapshot>): Promise<void> {
    return this.onUserChanged(event);
  }

  @OnDomainEvent('pistis.user.enabled')
  onUserEnabled(event: DomainEvent<UserSnapshot>): Promise<void> {
    return this.onUserChanged(event);
  }

  /**
   * An erased account (`docs/deletion.md`): the persons linked to it are
   * unlinked (`person.updated`) and kept, the organization's record of
   * someone who worked there, and `person-account.deleted` lets Kerykes tell
   * the organization's owners and admins, who delete the person or keep it.
   */
  @OnDomainEvent('pistis.user.deleted')
  async onUserDeleted(event: DomainEvent<UserDeletion>): Promise<void> {
    const userId = event.payload.userId;
    const linked = await this.persons.find({
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
    for (const entity of linked) {
      entity.userId = null;
      await this.saveLinkChange(entity);
      await this.events.emit({
        eventType: 'person-account.deleted',
        aggregateId: entity.id,
        aggregateVersion: entity.version,
        organizationId: entity.organizationId,
        payload: { personId: entity.id, userId },
      });
    }
  }

  /**
   * After a user event: persons linked to the user whose address is no
   * longer the user's are unlinked (and linked to the one other user with
   * their address, if there is one); persons waiting with the user's
   * address are linked to them when they're the only user with it. Works
   * from Polis's copy of the user (the newest event), so an older event
   * arriving late changes nothing.
   */
  private async onUserChanged(event: DomainEvent<UserSnapshot>): Promise<void> {
    await this.users.record(event);
    const user = await this.users.find(event.payload.userId);
    if (!user) {
      return;
    }
    const email = user.email?.trim().toLowerCase() ?? null;

    const linked = await this.persons.find({
      where: { userId: user.id },
      lock: { mode: 'pessimistic_write' },
    });
    for (const entity of linked) {
      if (entity.email === email) {
        continue;
      }
      entity.userId = null;
      entity.userId = await this.userFor(
        entity.organizationId,
        entity.email,
        entity.id,
      );
      await this.saveLinkChange(entity);
    }

    if (email && (await this.users.idsWithEmail(email)).length === 1) {
      const waiting = await this.persons.find({
        where: { email, userId: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      for (const entity of waiting) {
        if (await this.isLinked(entity.organizationId, user.id, entity.id)) {
          continue;
        }
        entity.userId = user.id;
        await this.saveLinkChange(entity);
      }
    }

    // Invitations of the persons linked to the user now: a new link, or a
    // verified address, may let them apply.
    for (const entity of await this.persons.find({
      where: { userId: user.id },
      lock: { mode: 'pessimistic_write' },
    })) {
      await this.invitations.applyFor(entity);
    }
  }

  /**
   * Publishes every person again as `person.updated`, at their current
   * version (the backfill: `POST /v1/persons/announce`). In batches, each
   * its own transaction; how many were published.
   */
  async announce(): Promise<number> {
    let announced = 0;
    let after: string | null = null;
    for (;;) {
      const batch = await this.announceBatch(after);
      announced += batch.count;
      if (!batch.last) {
        return announced;
      }
      after = batch.last;
    }
  }

  @Transactional()
  private async announceBatch(
    after: string | null,
  ): Promise<{ count: number; last: string | null }> {
    const entities = await this.persons.find({
      where: after ? { id: MoreThan(after) } : {},
      order: { id: 'ASC' },
      take: ANNOUNCE_BATCH,
    });
    const departments = await this.departments.of(
      entities.map((entity) => entity.id),
    );
    for (const entity of entities) {
      await this.emitChanged(
        'person.updated',
        entity,
        departments.get(entity.id) ?? [],
      );
    }
    return {
      count: entities.length,
      last:
        entities.length === ANNOUNCE_BATCH
          ? entities[entities.length - 1].id
          : null,
    };
  }

  /** A person whose linked user changed: a new version and `person.updated`. */
  private async saveLinkChange(entity: PersonEntity): Promise<void> {
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.persons.save(entity);
    const departments = await this.departments.of([entity.id]);
    await this.emitChanged(
      'person.updated',
      entity,
      departments.get(entity.id) ?? [],
    );
    await this.invitations.applyFor(entity);
  }

  /**
   * The user to link a person with this address to: the one user with it,
   * unless another person of the organization is linked to them already.
   */
  private async userFor(
    organizationId: string,
    email: string,
    personId: string,
  ): Promise<string | null> {
    const ids = await this.users.idsWithEmail(email);
    if (ids.length !== 1) {
      return null;
    }
    return (await this.isLinked(organizationId, ids[0], personId))
      ? null
      : ids[0];
  }

  private isLinked(
    organizationId: string,
    userId: string,
    exceptPersonId: string,
  ): Promise<boolean> {
    return this.persons.existsBy({
      organizationId,
      userId,
      id: Not(exceptPersonId),
    });
  }

  private async emitChanged(
    eventType: 'person.created' | 'person.updated',
    entity: PersonEntity,
    departmentIds: string[],
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: { personId: entity.id, userId: entity.userId, departmentIds },
    });
  }

  private async response(entity: PersonEntity): Promise<PersonResponse> {
    const departments = await this.departments.of([entity.id]);
    return this.withInvitation(entity, departments.get(entity.id) ?? []);
  }

  private async withInvitation(
    entity: PersonEntity,
    departmentIds: string[],
  ): Promise<PersonResponse> {
    const invitations = await this.invitations.summaries([entity.id]);
    return this.mapper.toResponse(
      entity,
      departmentIds,
      invitations.get(entity.id) ?? null,
    );
  }

  /** Scoped to the organization: another organization's person is a 404. */
  private async load(
    organizationId: string,
    personId: string,
    forUpdate = false,
  ): Promise<PersonEntity> {
    const entity = await this.persons.findOne({
      where: { id: personId, organizationId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Person ${personId} not found`);
    }
    return entity;
  }
}

/** The caller's `sub` (`createdBy`); every route that creates a person is authenticated. */
function callerSub(): string {
  const principal = currentPrincipal();
  if (!principal) {
    throw new Error('No authenticated principal');
  }
  return principal.sub;
}

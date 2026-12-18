import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, type Repository } from 'typeorm';

import {
  AccessControl,
  type ApiTypes,
  assertIfMatch,
  type DomainEvent,
  findPage,
  isUniqueViolation,
  mapPage,
  OnDomainEvent,
  PolisEvents,
  Transactional,
  type Page,
  type PageRequest,
} from '@polis/core';
import { MembershipsService, type SubjectType } from '@polis/memberships';
import { OrganizationsService } from '@polis/organizations';
import { UsersService } from '@polis/users';

import type { InvitationRequest } from './dto/invitation.request.js';
import type { InvitationResponse } from './dto/invitation.response.js';
import {
  PersonInvitationEntity,
  type InvitationRevokeReason,
  type InvitationStatus,
} from './person-invitation.entity.js';
import { PersonInvitationMapper } from './person-invitation.mapper.js';
import {
  InvitationNotPendingError,
  InvitationPendingError,
  PersonHasAccessError,
} from './person.errors.js';

/** A person as invitations need them: who, where, and their linked user. */
export interface InvitedPerson {
  id: string;
  organizationId: string;
  userId: string | null;
}

/** Organization roles that grant `member:manage`, which inviting needs. */
const MEMBER_MANAGERS: readonly string[] = ['owner', 'admin'];

/** Inviters whose memberships Polis keeps. */
const MEMBER_SUBJECTS: readonly string[] = ['user', 'service_account'];

/**
 * Invitations (`../docs/invitations.md`): an owner or admin invites a
 * person with a role, and Polis grants it as a membership once the person
 * is linked to a user whose email address is verified (while the
 * organization's `requireVerifiedEmail` is on), the invitation is still
 * pending and unexpired, and its inviter is still an owner or admin
 * (else it's revoked, `inviter_lost_access`). `PersonsService` calls
 * `applyFor` wherever a person's link or their user may have changed, in
 * the same transaction, so the access and the record of why it was granted
 * never diverge.
 */
@Injectable()
export class PersonInvitationsService {
  constructor(
    @InjectRepository(PersonInvitationEntity)
    private readonly invitations: Repository<PersonInvitationEntity>,
    private readonly mapper: PersonInvitationMapper,
    private readonly organizations: OrganizationsService,
    private readonly memberships: MembershipsService,
    private readonly users: UsersService,
    private readonly events: PolisEvents,
    private readonly access: AccessControl,
  ) {}

  /**
   * Invites a person (locked by the caller, in an organization that
   * accepts writes) as the caller, and applies it at once when it can be.
   */
  @Transactional()
  async invite(
    person: InvitedPerson,
    dto: InvitationRequest,
  ): Promise<InvitationResponse> {
    if (
      person.userId &&
      (await this.memberships.rolesOf(
        person.organizationId,
        'user',
        person.userId,
      )) !== null
    ) {
      throw new PersonHasAccessError(person.id);
    }
    if (
      await this.invitations.existsBy({
        personId: person.id,
        status: 'pending',
      })
    ) {
      throw new InvitationPendingError(person.id);
    }
    const caller = this.access.principal();
    const entity = this.mapper.toEntity(
      dto,
      person,
      { sub: caller.sub, subType: caller.subType },
      new Date(),
    );
    try {
      await this.invitations.insert(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new InvitationPendingError(person.id);
      }
      throw error;
    }
    await this.events.emit({
      eventType: 'person-invitation.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        invitationId: entity.id,
        personId: entity.personId,
        role: entity.role,
        invitedBy: entity.invitedBy,
        expiresAt: entity.expiresAt.toISOString(),
      },
    });
    await this.applyTo(entity, person.userId);

    return this.mapper.toResponse(entity);
  }

  /** The person's current or last invitation; 404 if they never had one. */
  async current(person: InvitedPerson): Promise<InvitationResponse> {
    const entity = await this.latest(person.id);
    if (!entity) {
      throw new NotFoundException(`Person ${person.id} has no invitation`);
    }
    return this.mapper.toResponse(entity);
  }

  /** Each person's current or last invitation, for persons' responses. */
  async summaries(
    personIds: readonly string[],
  ): Promise<Map<string, ApiTypes.InvitationSummary>> {
    if (personIds.length === 0) {
      return new Map();
    }
    const entities = await this.invitations
      .createQueryBuilder('invitation')
      .distinctOn(['invitation.personId'])
      .where('invitation.personId IN (:...personIds)', {
        personIds: [...new Set(personIds)],
      })
      .orderBy('invitation.personId')
      .addOrderBy('invitation.createdAt', 'DESC')
      .addOrderBy('invitation.id', 'DESC')
      .getMany();
    return new Map(
      entities.map((entity) => [
        entity.personId,
        this.mapper.toSummary(entity),
      ]),
    );
  }

  /** The organization's invitations, newest first; `status` narrows them. */
  async list(
    organizationId: string,
    query: PageRequest & { status?: InvitationStatus },
  ): Promise<Page<InvitationResponse>> {
    await this.organizations.assertExists(organizationId);
    const { status, ...page } = query;
    const entities = await findPage(
      this.invitations,
      {
        where: { organizationId, ...(status ? { status } : {}) },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  /**
   * Revokes the person's pending invitation (`If-Match` with its version).
   * A revoked one is returned as it is; an accepted or expired one is
   * `INVITATION_NOT_PENDING`.
   */
  @Transactional()
  async revoke(person: InvitedPerson): Promise<InvitationResponse> {
    const entity = await this.latest(person.id, true);
    if (!entity) {
      throw new NotFoundException(`Person ${person.id} has no invitation`);
    }
    assertIfMatch(entity.version, `Invitation ${entity.id}`);
    if (entity.status === 'revoked') {
      return this.mapper.toResponse(entity);
    }
    if (entity.status !== 'pending') {
      throw new InvitationNotPendingError(entity.id, entity.status);
    }
    await this.revokeEntity(entity, 'revoked', this.access.principal().sub);
    return this.mapper.toResponse(entity);
  }

  /**
   * Applies the person's pending invitation if it can be now: after they
   * were linked to a user, or their user changed (a verified address), or
   * the organization stopped requiring verified addresses. In the caller's
   * transaction; nothing happens without a pending invitation or a user.
   */
  @Transactional()
  async applyFor(person: InvitedPerson): Promise<void> {
    if (!person.userId) {
      return;
    }
    const entity = await this.invitations.findOne({
      where: { personId: person.id, status: 'pending' },
      lock: { mode: 'pessimistic_write' },
    });
    if (entity) {
      await this.applyTo(entity, person.userId);
    }
  }

  /** The persons of the organization with a pending invitation. */
  async pendingPersonIds(organizationId: string): Promise<string[]> {
    const entities = await this.invitations.find({
      where: { organizationId, status: 'pending' },
      select: { personId: true },
    });
    return entities.map((entity) => entity.personId);
  }

  /** A deleted person's pending invitation is revoked, in the deletion's transaction. */
  @OnDomainEvent('polis.person.deleted')
  async onPersonDeleted(
    event: DomainEvent<{ personId: string }>,
  ): Promise<void> {
    const entity = await this.invitations.findOne({
      where: { personId: event.payload.personId, status: 'pending' },
      lock: { mode: 'pessimistic_write' },
    });
    if (entity) {
      await this.revokeEntity(entity, 'person_deleted', null);
    }
  }

  /**
   * Marks pending invitations past their time as expired, with their
   * events: up to `limit`, in one transaction, skipping rows another
   * instance holds. How many expired.
   */
  @Transactional()
  async expireDue(now: Date, limit: number): Promise<number> {
    const due = await this.invitations.find({
      where: { status: 'pending', expiresAt: LessThanOrEqual(now) },
      order: { expiresAt: 'ASC' },
      take: limit,
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    for (const entity of due) {
      await this.expire(entity, now);
    }
    return due.length;
  }

  /**
   * The checks of `../docs/invitations.md` (When it's applied), on a
   * pending invitation the caller locked.
   */
  private async applyTo(
    entity: PersonInvitationEntity,
    userId: string | null,
    now = new Date(),
  ): Promise<void> {
    if (entity.status !== 'pending' || !userId) {
      return;
    }
    if (entity.expiresAt <= now) {
      await this.expire(entity, now);
      return;
    }
    const policy = await this.organizations.invitationPolicy(
      entity.organizationId,
    );
    // A suspended organization grants nothing; the invitation waits.
    if (!policy?.acceptsWrites) {
      return;
    }
    const user = await this.users.find(userId);
    if (!user || (policy.requireVerifiedEmail && !user.emailVerified)) {
      return;
    }
    const inviterRoles = MEMBER_SUBJECTS.includes(entity.invitedByType)
      ? await this.memberships.rolesOf(
          entity.organizationId,
          entity.invitedByType as SubjectType,
          entity.invitedBy,
        )
      : null;
    if (!inviterRoles?.some((role) => MEMBER_MANAGERS.includes(role))) {
      await this.revokeEntity(entity, 'inviter_lost_access', null);
      return;
    }
    let membershipId: string | null = null;
    if (
      (await this.memberships.rolesOf(
        entity.organizationId,
        'user',
        userId,
      )) === null
    ) {
      membershipId = (
        await this.memberships.grantFromInvitation(
          entity.organizationId,
          userId,
          entity.role,
          entity.invitedBy,
        )
      ).id;
    }
    entity.status = 'accepted';
    entity.decidedAt = now;
    entity.membershipId = membershipId;
    entity.version += 1;
    await this.invitations.save(entity);
    await this.events.emit({
      eventType: 'person-invitation.accepted',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        invitationId: entity.id,
        personId: entity.personId,
        userId,
        role: entity.role,
        invitedBy: entity.invitedBy,
        membershipId,
      },
    });
  }

  private async revokeEntity(
    entity: PersonInvitationEntity,
    reason: InvitationRevokeReason,
    revokedBy: string | null,
  ): Promise<void> {
    entity.status = 'revoked';
    entity.decidedAt = new Date();
    entity.revokedBy = revokedBy;
    entity.revokeReason = reason;
    entity.version += 1;
    await this.invitations.save(entity);
    await this.events.emit({
      eventType: 'person-invitation.revoked',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        invitationId: entity.id,
        personId: entity.personId,
        invitedBy: entity.invitedBy,
        reason,
      },
    });
  }

  private async expire(
    entity: PersonInvitationEntity,
    now: Date,
  ): Promise<void> {
    entity.status = 'expired';
    entity.decidedAt = now;
    entity.version += 1;
    await this.invitations.save(entity);
    await this.events.emit({
      eventType: 'person-invitation.expired',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        invitationId: entity.id,
        personId: entity.personId,
        invitedBy: entity.invitedBy,
      },
    });
  }

  private latest(
    personId: string,
    forUpdate = false,
  ): Promise<PersonInvitationEntity | null> {
    return this.invitations.findOne({
      where: { personId },
      order: { createdAt: 'DESC', id: 'DESC' },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }
}

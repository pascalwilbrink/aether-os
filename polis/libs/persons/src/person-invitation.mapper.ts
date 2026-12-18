import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@polis/core';

import type { InvitationRequest } from './dto/invitation.request.js';
import type { InvitationResponse } from './dto/invitation.response.js';
import { PersonInvitationEntity } from './person-invitation.entity.js';

/** How long an invitation stays pending unless the request says. */
export const DEFAULT_INVITATION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class PersonInvitationMapper {
  /** A new, pending invitation; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: InvitationRequest,
    person: { id: string; organizationId: string },
    inviter: { sub: string; subType: string },
    now: Date,
  ): PersonInvitationEntity {
    const days = dto.expiresInDays ?? DEFAULT_INVITATION_DAYS;
    return Object.assign(new PersonInvitationEntity(), {
      id: uuidv7(),
      organizationId: person.organizationId,
      personId: person.id,
      role: dto.role,
      status: 'pending',
      invitedBy: inviter.sub,
      invitedByType: inviter.subType,
      createdAt: now,
      expiresAt: new Date(now.getTime() + days * DAY_MS),
      decidedAt: null,
      revokedBy: null,
      revokeReason: null,
      membershipId: null,
      version: 1,
    } satisfies PersonInvitationEntity);
  }

  toResponse(entity: PersonInvitationEntity): InvitationResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      personId: entity.personId,
      role: entity.role,
      status: entity.status,
      invitedBy: entity.invitedBy,
      createdAt: entity.createdAt.toISOString(),
      expiresAt: entity.expiresAt.toISOString(),
      decidedAt: entity.decidedAt?.toISOString() ?? null,
      revokedBy: entity.revokedBy,
      revokeReason: entity.revokeReason,
      membershipId: entity.membershipId,
      version: entity.version,
    };
  }

  toSummary(entity: PersonInvitationEntity): ApiTypes.InvitationSummary {
    return {
      id: entity.id,
      role: entity.role,
      status: entity.status,
      expiresAt: entity.expiresAt.toISOString(),
    };
  }
}

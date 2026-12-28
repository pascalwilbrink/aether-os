import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { DomainError, Transactional } from '@pistis/core';
import {
  AccountEmailsService,
  MfaService,
  UserProvidersService,
  UsersService,
} from '@pistis/users';

import { OidcPayloadEntity } from './oidc-payload.entity.js';
import { PolisDirectory } from './polis-directory.js';

/** Erasing someone who is an organization's only owner (`docs/deletion.md`). */
export class SoleOwnerError extends DomainError {
  constructor(
    readonly organizations: { organizationId: string; name: string }[],
  ) {
    super(
      `They're the only owner of ${organizations
        .map(
          (organization) =>
            `${organization.name} (${organization.organizationId})`,
        )
        .join(', ')}: give it another owner or delete it first.`,
      'SOLE_OWNER',
    );
  }
}

/**
 * Erasing a person's account (`docs/deletion.md`, Erasing a person's
 * account): refused while they're an organization's only owner (asked of
 * Polis); then, in one transaction, their identities and password, emailed
 * links, oidc-provider's sessions, grants, codes and refresh tokens (signing
 * them out everywhere), and the user kept as a tombstone with `user.deleted`.
 * Access tokens already issued expire on their own within minutes, and
 * Polis's revoked memberships make every service refuse them before then.
 */
@Injectable()
export class AccountErasureService {
  constructor(
    private readonly users: UsersService,
    private readonly providers: UserProvidersService,
    private readonly emails: AccountEmailsService,
    private readonly polis: PolisDirectory,
    @InjectRepository(OidcPayloadEntity)
    private readonly payloads: Repository<OidcPayloadEntity>,
    private readonly mfa: MfaService,
  ) {}

  /** 404 for an unknown user; an erased one again does nothing. */
  async erase(userId: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (user.status === 'deleted') {
      return;
    }
    const sole = await this.polis.soleOwnerships(userId);
    if (sole.length > 0) {
      throw new SoleOwnerError(sole);
    }
    await this.eraseRows(userId);
  }

  @Transactional()
  private async eraseRows(userId: string): Promise<void> {
    await this.providers.removeAll(userId);
    await this.emails.forget(userId);
    await this.mfa.forget(userId);
    // Sessions, grants, codes and refresh tokens carry the account; an
    // interaction carries it in its result or session.
    await this.payloads
      .createQueryBuilder()
      .delete()
      .where(
        `payload->>'accountId' = :userId
          OR payload #>> '{session,accountId}' = :userId
          OR payload #>> '{result,login,accountId}' = :userId`,
        { userId },
      )
      .execute();
    await this.users.erase(userId, new Date());
  }
}

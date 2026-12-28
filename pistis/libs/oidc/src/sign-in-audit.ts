import { Injectable, Logger } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import { PistisEvents, Transactional } from '@pistis/core';
import {
  normalizeLogin,
  PASSWORD_PROVIDER,
  UserProvidersService,
} from '@pistis/users';

import { PolisDirectory } from './polis-directory.js';
import { organizationOf, requestedResources } from './resources.js';

/**
 * How a person signed in, kept on the login's interaction result (beside
 * oidc-provider's `login`), so consent can tell. Absent at consent when
 * no credentials were asked this time: Pistis's own session signed them in.
 */
export interface SignInSubmission {
  method: 'password' | 'external' | 'passkey';
  provider: string | null;
}

/** The interaction result key `SignInSubmission` is kept under. */
export const SIGN_IN_SUBMISSION = 'aetherSignIn';

export type SignInFailureReason =
  'invalid_credentials' | 'user_disabled' | 'invalid_second_factor';

/** A failed sign-in, as the sign-in pages know it. */
export interface FailedSignIn {
  /** `password`: the login typed; `external`: the user, once known. */
  login?: string;
  userId?: string;
  method: 'password' | 'external';
  provider: string | null;
  reason: SignInFailureReason;
  clientId: string;
  /** The interaction's `resource` parameter. */
  resource: unknown;
}

/**
 * People signing in to an organization, for its audit log (Mnemon,
 * `../../../docs/audit.md`): `sign-in.succeeded` and `sign-in.failed`, with
 * IDs only (never a login, email address or IP address).
 *
 * - A sign-in succeeds for an organization when consent grants an app its
 *   resource (`urn:aether-os:org:<id>`), which happens at every sign-in and
 *   organization switch of Iris and Atlas. A sign-in for the platform
 *   resource alone names no organization and isn't recorded.
 * - A failure is recorded only for an account that's a member of the
 *   organization asked for, so nobody can fill an organization's log by
 *   guessing logins against its ID. It runs in the background: the page
 *   answers as fast whether or not the login exists.
 */
@Injectable()
export class SignInAudit {
  private readonly logger = new Logger(SignInAudit.name);

  constructor(
    private readonly events: PistisEvents,
    private readonly directory: PolisDirectory,
    private readonly providers: UserProvidersService,
  ) {}

  /** After consent granted `resources` (each organization checked already). */
  @Transactional()
  async succeeded(input: {
    userId: string;
    clientId: string;
    resources: readonly string[];
    submission: SignInSubmission | undefined;
  }): Promise<void> {
    for (const organizationId of organizationsOf(input.resources)) {
      const id = uuidv7();
      await this.events.emit({
        eventType: 'sign-in.succeeded',
        aggregateId: id,
        aggregateVersion: 1,
        organizationId,
        actor: { sub: input.userId, sub_type: 'user' },
        payload: {
          userId: input.userId,
          clientId: input.clientId,
          method: input.submission?.method ?? 'session',
          provider: input.submission?.provider ?? null,
        },
      });
    }
  }

  /** Records `failure` in the background; never throws. */
  failedInBackground(failure: FailedSignIn): void {
    this.failed(failure).catch((error: unknown) => {
      this.logger.warn(
        `A failed sign-in wasn't recorded: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  /** Records `failure` for every organization asked for its account is a member of. */
  async failed(failure: FailedSignIn): Promise<void> {
    const organizations = organizationsOf(requestedResources(failure.resource));
    if (organizations.length === 0) {
      return;
    }
    const userId = failure.userId ?? (await this.userOfLogin(failure.login));
    if (!userId) {
      return;
    }
    const members: string[] = [];
    for (const organizationId of organizations) {
      if (await this.directory.membershipRoles(userId, organizationId)) {
        members.push(organizationId);
      }
    }
    if (members.length > 0) {
      await this.emitFailures(userId, members, failure);
    }
  }

  @Transactional()
  private async emitFailures(
    userId: string,
    organizations: readonly string[],
    failure: FailedSignIn,
  ): Promise<void> {
    for (const organizationId of organizations) {
      const id = uuidv7();
      await this.events.emit({
        eventType: 'sign-in.failed',
        aggregateId: id,
        aggregateVersion: 1,
        organizationId,
        // Whoever tried is unknown: not the account's owner, perhaps.
        actor: null,
        payload: {
          userId,
          clientId: failure.clientId,
          method: failure.method,
          provider: failure.provider,
          reason: failure.reason,
        },
      });
    }
  }

  private async userOfLogin(login: string | undefined): Promise<string | null> {
    if (!login) {
      return null;
    }
    const identity = await this.providers.findByIdentity(
      PASSWORD_PROVIDER,
      normalizeLogin(login),
    );
    return identity?.userId ?? null;
  }
}

/** The organizations among `resources`, each once. */
function organizationsOf(resources: readonly string[]): string[] {
  const organizations = new Set<string>();
  for (const resource of resources) {
    const organizationId = organizationOf(resource);
    if (organizationId) {
      organizations.add(organizationId);
    }
  }
  return [...organizations];
}

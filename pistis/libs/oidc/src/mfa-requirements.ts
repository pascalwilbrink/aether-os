import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@pistis/core';

import { mfaRequiredFor, PolisDirectory } from './polis-directory.js';
import { organizationOf, requestedResources } from './resources.js';

/**
 * Whether a sign-in needs a second factor it hasn't got (`docs/mfa.md`,
 * Requiring it): the organizations' `requireMfa` for the person's roles,
 * from Polis at every sign-in and every token issued, and
 * `PISTIS_REQUIRE_MFA` for every password sign-in. `amr` is the sign-in's
 * (RFC 8176): `mfa` in it meets every requirement.
 */
@Injectable()
export class MfaRequirements {
  private readonly platformWide: boolean;

  constructor(
    private readonly directory: PolisDirectory,
    config: ConfigService<Env, true>,
  ) {
    this.platformWide = config.get('PISTIS_REQUIRE_MFA', { infer: true });
  }

  /** For a sign-in asking for `resource` (oidc-provider's parameter): any organization of it requiring one, or the platform. */
  async unmet(
    userId: string,
    resource: unknown,
    amr: readonly string[] | undefined,
  ): Promise<boolean> {
    if (amr?.includes('mfa')) return false;
    if (this.platformWide && amr?.includes('pwd')) return true;
    for (const requested of requestedResources(resource)) {
      const organizationId = organizationOf(requested);
      if (!organizationId) continue;
      const roles = await this.directory.membershipRoles(
        userId,
        organizationId,
      );
      if (
        roles &&
        mfaRequiredFor(
          await this.directory.mfaRequirement(organizationId),
          roles,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  /** When issuing a token, the member's roles known (null: no organization). */
  async unmetForToken(
    organizationId: string | null,
    roles: readonly string[] | null,
    amr: readonly string[] | undefined,
  ): Promise<boolean> {
    if (amr?.includes('mfa')) return false;
    if (this.platformWide && amr?.includes('pwd')) return true;
    if (!organizationId || !roles) return false;
    return mfaRequiredFor(
      await this.directory.mfaRequirement(organizationId),
      roles,
    );
  }
}

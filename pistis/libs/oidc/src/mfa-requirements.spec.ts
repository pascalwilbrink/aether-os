import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';

import type { Env } from '@pistis/core';

import { MfaRequirements } from './mfa-requirements.js';
import {
  mfaRequiredFor,
  type MfaRequirement,
  type PolisDirectory,
} from './polis-directory.js';
import { amrOf } from './second-factor-sign-in.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const RESOURCE = `urn:aether-os:org:${ORG}`;

function requirements(
  requirement: MfaRequirement,
  roles: string[] | null,
  platformWide = false,
): MfaRequirements {
  const directory = {
    membershipRoles: () => Promise.resolve(roles),
    mfaRequirement: () => Promise.resolve(requirement),
  } as unknown as PolisDirectory;
  const config = {
    get: () => platformWide,
  } as unknown as ConfigService<Env, true>;
  return new MfaRequirements(directory, config);
}

describe('requiring a second factor', () => {
  it('covers roles as the organization says', () => {
    expect(mfaRequiredFor('none', ['owner'])).toBe(false);
    expect(mfaRequiredFor('admins', ['member'])).toBe(false);
    expect(mfaRequiredFor('admins', ['admin'])).toBe(true);
    expect(mfaRequiredFor('admins', ['owner', 'member'])).toBe(true);
    expect(mfaRequiredFor('everyone', ['viewer'])).toBe(true);
  });

  it('asks a sign-in without mfa for an organization requiring it', async () => {
    const admins = requirements('admins', ['admin']);
    await expect(admins.unmet('u', RESOURCE, ['pwd'])).resolves.toBe(true);
    await expect(admins.unmet('u', RESOURCE, undefined)).resolves.toBe(true);
    await expect(
      admins.unmet('u', RESOURCE, ['pwd', 'otp', 'mfa']),
    ).resolves.toBe(false);
    // The platform resource, or someone not a member: nothing to require.
    await expect(admins.unmet('u', undefined, ['pwd'])).resolves.toBe(false);
    await expect(
      requirements('everyone', null).unmet('u', RESOURCE, ['pwd']),
    ).resolves.toBe(false);
    await expect(
      requirements('admins', ['member']).unmet('u', RESOURCE, ['pwd']),
    ).resolves.toBe(false);
  });

  it('asks every password sign-in with PISTIS_REQUIRE_MFA, not a provider’s', async () => {
    const platform = requirements('none', ['member'], true);
    await expect(platform.unmet('u', undefined, ['pwd'])).resolves.toBe(true);
    await expect(platform.unmet('u', undefined, undefined)).resolves.toBe(
      false,
    );
    await expect(platform.unmetForToken(null, null, ['pwd'])).resolves.toBe(
      true,
    );
    await expect(
      platform.unmetForToken(null, null, ['pwd', 'hwk', 'mfa']),
    ).resolves.toBe(false);
  });

  it('checks tokens against the roles they carry', async () => {
    const everyone = requirements('everyone', ['member']);
    await expect(
      everyone.unmetForToken(ORG, ['member'], ['pwd']),
    ).resolves.toBe(true);
    await expect(everyone.unmetForToken(null, null, ['pwd'])).resolves.toBe(
      false,
    );
  });

  it('says `fed` instead of `pwd` after an external provider', () => {
    expect(
      amrOf(
        { method: 'otp' },
        {
          method: 'external',
          provider: 'acme',
          amr: ['fed'],
          askPistis: false,
        },
      ),
    ).toEqual(['fed', 'otp', 'mfa']);
    expect(amrOf({ method: 'recovery_code', recoveryCodesLeft: 9 })).toEqual([
      'pwd',
      'mfa',
    ]);
  });
});

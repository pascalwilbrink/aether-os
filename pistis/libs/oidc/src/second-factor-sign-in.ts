import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Adapter } from 'oidc-provider';
import { Repository } from 'typeorm';

import {
  MfaService,
  UsersService,
  type SecondFactorResult,
} from '@pistis/users';

import { MfaRequirements } from './mfa-requirements.js';
import { OidcPayloadEntity } from './oidc-payload.entity.js';
import { PasskeyCeremonies, type PasskeyPrompt } from './passkey-ceremonies.js';
import { postgresOidcAdapter } from './postgres-oidc-adapter.js';

/** How long the second-factor page waits after the password: 5 minutes. */
export const SECOND_FACTOR_TTL_SECONDS = 5 * 60;

/** How the first factor went: Pistis's password, or an external provider. */
export type FirstFactor =
  | { method: 'password'; provider: null }
  | {
      method: 'external';
      provider: string;
      /** What Pistis records of the provider's sign-in: `fed`, or `fed mfa`. */
      amr: string[];
      /** The provider's `secondFactor: pistis`: Pistis's own factor follows, as after a password. */
      askPistis: boolean;
    };

/** A first factor checked, a second factor still to come. */
export interface PendingSecondFactor {
  /** The user (`accountId`, so erasing the account deletes it too). */
  accountId: string;
  /** When the first factor was checked (ms). */
  passwordAt: number;
  first: FirstFactor;
  /**
   * The person has no factor and this sign-in needs one (`docs/mfa.md`,
   * Requiring it): they set one up before it finishes.
   */
  setup: boolean;
  /** Set up: the `amr` to finish with, once the recovery codes were shown. */
  added?: string[];
}

const PASSWORD: FirstFactor = { method: 'password', provider: null };

/**
 * The step between the password and the end of a sign-in for a user with a
 * second factor (`../../../docs/mfa.md`, Signing in): a pending sign-in in
 * `oidc_payloads` (kind `MfaChallenge`), keyed by the interaction's `uid`,
 * for 5 minutes and once. Only the browser holding the interaction reaches
 * it (oidc-provider's `interactionDetails` checks its cookie first).
 */
@Injectable()
export class SecondFactorSignIn {
  private readonly pending: Adapter;

  constructor(
    @InjectRepository(OidcPayloadEntity)
    payloads: Repository<OidcPayloadEntity>,
    private readonly mfa: MfaService,
    private readonly passkeys: PasskeyCeremonies,
    private readonly requirements: MfaRequirements,
    private readonly users: UsersService,
  ) {
    this.pending = new (postgresOidcAdapter(payloads))('MfaChallenge');
  }

  /**
   * After the first factor: what the sign-in still needs. A password user
   * with a factor always gives it, and so does a provider's user when the
   * provider leaves second factors to Pistis; anyone else only when this
   * sign-in requires one (`MfaRequirements`; a provider's own second factor
   * meets it), giving theirs or, without one, setting one up. Null: it can
   * finish.
   */
  async nextStep(
    userId: string,
    resource: unknown,
    first: FirstFactor,
  ): Promise<'second-factor' | 'setup' | null> {
    const user = await this.users.findById(userId);
    const asksPistis = first.method === 'password' || first.askPistis;
    if (asksPistis && user.mfaEnabled) {
      return 'second-factor';
    }
    const required = await this.requirements.unmet(
      userId,
      resource,
      firstAmr(first),
    );
    if (!required) return null;
    return user.mfaEnabled ? 'second-factor' : 'setup';
  }

  async begin(
    uid: string,
    userId: string,
    options: { first?: FirstFactor; setup?: boolean; now?: number } = {},
  ): Promise<void> {
    await this.save(uid, {
      accountId: userId,
      passwordAt: options.now ?? Date.now(),
      first: options.first ?? PASSWORD,
      setup: options.setup ?? false,
    });
  }

  /** A factor set up: finish with `amr` once the recovery codes were shown. */
  async factorAdded(
    uid: string,
    pending: PendingSecondFactor,
    amr: string[],
  ): Promise<void> {
    await this.save(uid, { ...pending, added: amr });
  }

  private async save(uid: string, value: PendingSecondFactor): Promise<void> {
    await this.pending.upsert(
      uid,
      value as unknown as Record<string, unknown>,
      SECOND_FACTOR_TTL_SECONDS,
    );
  }

  /** The interaction's pending sign-in, if it's still waiting. */
  async find(uid: string): Promise<PendingSecondFactor | undefined> {
    const found = (await this.pending.find(uid)) as
      Partial<PendingSecondFactor> | undefined;
    if (
      typeof found?.accountId !== 'string' ||
      typeof found.passwordAt !== 'number'
    ) {
      return undefined;
    }
    const stored = found.first as Partial<Record<string, unknown>> | undefined;
    const first: FirstFactor =
      stored?.method === 'external' && typeof stored.provider === 'string'
        ? {
            method: 'external',
            provider: stored.provider,
            amr:
              Array.isArray(stored.amr) &&
              stored.amr.every((value) => typeof value === 'string')
                ? stored.amr
                : ['fed'],
            askPistis: stored.askPistis === true,
          }
        : PASSWORD;
    return {
      accountId: found.accountId,
      passwordAt: found.passwordAt,
      first,
      setup: found.setup === true,
      ...(Array.isArray(found.added) ? { added: found.added } : {}),
    };
  }

  verify(userId: string, code: string): Promise<SecondFactorResult | null> {
    return this.mfa.verify(userId, code);
  }

  /** A prompt to add a passkey or security key while signing in. */
  async setupPrompt(userId: string): Promise<PasskeyPrompt> {
    return this.passkeys.registrationPrompt(
      userId,
      await this.accountLabel(userId),
    );
  }

  /** How authenticators label the account: its email address, else its name. */
  async accountLabel(userId: string): Promise<string> {
    const user = await this.users.findById(userId);
    return user.email ?? user.displayName;
  }

  /** A passkey prompt for the second-factor page, or null when the user has no passkey. */
  passkeyPrompt(userId: string): Promise<PasskeyPrompt | null> {
    return this.passkeys.authenticationPrompt(userId, 'sign-in');
  }

  /** Checks a passkey's answer to the page's challenge; null when it fails. */
  verifyPasskey(
    userId: string,
    credential: unknown,
    challengeId: unknown,
  ): Promise<SecondFactorResult | null> {
    return this.passkeys.authenticate(
      userId,
      credential,
      challengeId,
      'sign-in',
    );
  }

  async end(uid: string): Promise<void> {
    await this.pending.destroy(uid);
  }
}

/** The `amr` of a first factor alone: `pwd`, or the provider's (`fed`, maybe `mfa`). */
export function firstAmr(first: FirstFactor): string[] {
  return first.method === 'password' ? ['pwd'] : first.amr;
}

/**
 * RFC 8176's `amr` for a first factor and then `result`: `pwd` for a
 * password, `fed` for an external provider (`docs/mfa.md`, External
 * providers), then `otp` for an app's code, `swk` for a synced passkey, `hwk` for a key
 * bound to a device, and nothing more for a recovery code.
 */
export function amrOf(
  result: SecondFactorResult,
  first: FirstFactor = PASSWORD,
): string[] {
  const base = first.method === 'password' ? ['pwd'] : ['fed'];
  switch (result.method) {
    case 'otp':
      return [...base, 'otp', 'mfa'];
    case 'webauthn':
      return [...base, result.backedUp ? 'swk' : 'hwk', 'mfa'];
    case 'recovery_code':
      return [...base, 'mfa'];
  }
}

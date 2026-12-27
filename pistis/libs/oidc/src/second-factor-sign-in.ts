import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Adapter } from 'oidc-provider';
import { Repository } from 'typeorm';

import { MfaService, type SecondFactorResult } from '@pistis/users';

import { OidcPayloadEntity } from './oidc-payload.entity.js';
import { PasskeyCeremonies, type PasskeyPrompt } from './passkey-ceremonies.js';
import { postgresOidcAdapter } from './postgres-oidc-adapter.js';

/** How long the second-factor page waits after the password: 5 minutes. */
export const SECOND_FACTOR_TTL_SECONDS = 5 * 60;

/** A password checked, a second factor still to come. */
export interface PendingSecondFactor {
  /** The user (`accountId`, so erasing the account deletes it too). */
  accountId: string;
  /** When the password was checked (ms). */
  passwordAt: number;
}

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
  ) {
    this.pending = new (postgresOidcAdapter(payloads))('MfaChallenge');
  }

  async begin(uid: string, userId: string, now = Date.now()): Promise<void> {
    await this.pending.upsert(
      uid,
      { accountId: userId, passwordAt: now } satisfies PendingSecondFactor,
      SECOND_FACTOR_TTL_SECONDS,
    );
  }

  /** The interaction's pending sign-in, if it's still waiting. */
  async find(uid: string): Promise<PendingSecondFactor | undefined> {
    const found = (await this.pending.find(uid)) as
      Partial<PendingSecondFactor> | undefined;
    return typeof found?.accountId === 'string' &&
      typeof found.passwordAt === 'number'
      ? { accountId: found.accountId, passwordAt: found.passwordAt }
      : undefined;
  }

  verify(userId: string, code: string): Promise<SecondFactorResult | null> {
    return this.mfa.verify(userId, code);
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

/**
 * RFC 8176's `amr` for a password and then `result`: `otp` for an app's
 * code, `swk` for a synced passkey, `hwk` for a key bound to a device, and
 * nothing more for a recovery code.
 */
export function amrOf(result: SecondFactorResult): string[] {
  switch (result.method) {
    case 'otp':
      return ['pwd', 'otp', 'mfa'];
    case 'webauthn':
      return ['pwd', result.backedUp ? 'swk' : 'hwk', 'mfa'];
    case 'recovery_code':
      return ['pwd', 'mfa'];
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { IsNull, Not, Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { Transactional } from '@pistis/core';

import { UsersService } from '../users.service.js';
import { MFA_OPTIONS, type MfaOptions, MfaService } from './mfa.service.js';
import { UserFactorEntity } from './user-factor.entity.js';

/** A passkey or security key that couldn't be registered or didn't sign in. */
export class PasskeyRejectedError extends Error {}

/** A passkey as the page that registered it needs to know. */
export interface PasskeyRegistered {
  factorId: string;
  backedUp: boolean;
  /** The first factor's new recovery codes, to show once; else null. */
  recoveryCodes: string[] | null;
}

/**
 * Passkeys and security keys as second factors (`../../../../docs/mfa.md`,
 * Passkeys and security keys): WebAuthn's registration and authentication
 * ceremonies with `@simplewebauthn/server`, Pistis's pages' origin as the
 * relying party. Attestation `none` (any authenticator), user verification
 * preferred, not required: the password is the first factor. A credential
 * belongs to one user (`credential_id` is unique); a signature counter that
 * doesn't move forward refuses it (a cloned key), unless the authenticator
 * keeps none (0, as synced passkeys do).
 *
 * The challenges are the caller's to keep, once each (`WebAuthnChallenges`
 * in `@pistis/oidc`): options here, verification with the challenge back.
 */
@Injectable()
export class PasskeysService {
  constructor(
    @InjectRepository(UserFactorEntity)
    private readonly factors: Repository<UserFactorEntity>,
    private readonly users: UsersService,
    private readonly mfa: MfaService,
    @Inject(MFA_OPTIONS) private readonly options: MfaOptions,
  ) {}

  /** Options for `navigator.credentials.create`, excluding the user's own credentials. */
  async registrationOptions(
    userId: string,
    userName: string,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const user = await this.users.findById(userId);
    const existing = await this.credentialsOf(userId);
    return generateRegistrationOptions({
      rpName: this.options.webauthn.rpName,
      rpID: this.options.webauthn.rpId,
      userName,
      userDisplayName: user.displayName,
      // The user's ID, so authenticators keep one passkey per account.
      userID: new TextEncoder().encode(userId),
      attestationType: 'none',
      excludeCredentials: existing.map(descriptor),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
    });
  }

  /** Verifies a new credential and keeps it as a factor named `name`. */
  @Transactional()
  async register(
    userId: string,
    name: string,
    response: RegistrationResponseJSON,
    expectedChallenge: string,
    now = new Date(),
  ): Promise<PasskeyRegistered> {
    await this.users.lock(userId);
    let verified: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verified = await verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: this.options.webauthn.origin,
        expectedRPID: this.options.webauthn.rpId,
        requireUserVerification: false,
      });
    } catch (error) {
      throw new PasskeyRejectedError(messageOf(error));
    }
    if (!verified.verified) {
      throw new PasskeyRejectedError('The registration was not verified');
    }
    const info = verified.registrationInfo;
    if (await this.factors.existsBy({ credentialId: info.credential.id })) {
      throw new PasskeyRejectedError('That passkey is registered already');
    }
    const id = uuidv7();
    await this.factors.insert({
      id,
      userId,
      kind: 'webauthn',
      name,
      secretCiphertext: null,
      keyId: null,
      lastStep: null,
      credentialId: info.credential.id,
      publicKey: Buffer.from(info.credential.publicKey),
      signCount: String(info.credential.counter),
      transports:
        info.credential.transports ?? response.response.transports ?? [],
      aaguid: info.aaguid,
      backedUp: info.credentialBackedUp,
      confirmedAt: now,
      createdAt: now,
      lastUsedAt: null,
    });
    return {
      factorId: id,
      backedUp: info.credentialBackedUp,
      recoveryCodes: await this.mfa.factorAdded(userId, name, now),
    };
  }

  /** Options for `navigator.credentials.get`, or null when the user has no passkey. */
  async authenticationOptions(
    userId: string,
  ): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
    const credentials = await this.credentialsOf(userId);
    if (credentials.length === 0) return null;
    return generateAuthenticationOptions({
      rpID: this.options.webauthn.rpId,
      allowCredentials: credentials.map(descriptor),
      userVerification: 'preferred',
    });
  }

  /**
   * Checks an assertion from one of the user's credentials: whether it's a
   * synced passkey (`swk`) or bound to a device (`hwk`). Throws
   * `PasskeyRejectedError` when it isn't theirs, doesn't verify, or its
   * counter went backwards.
   */
  @Transactional()
  async authenticate(
    userId: string,
    response: AuthenticationResponseJSON,
    expectedChallenge: string,
    now = new Date(),
  ): Promise<{ method: 'webauthn'; backedUp: boolean }> {
    const factor = await this.factors.findOneBy({
      userId,
      kind: 'webauthn',
      credentialId: response.id,
      confirmedAt: Not(IsNull()),
    });
    if (!factor) {
      throw new PasskeyRejectedError('Not one of this account’s passkeys');
    }
    const backedUp = await this.verify(
      factor,
      response,
      expectedChallenge,
      false,
      now,
    );
    return { method: 'webauthn', backedUp };
  }

  /**
   * Options for signing in with a passkey alone (`docs/mfa.md`, step 6):
   * no account named, so no credentials listed (the authenticator offers
   * the passkeys it keeps for Pistis), and user verification required.
   */
  passkeySignInOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
    return generateAuthenticationOptions({
      rpID: this.options.webauthn.rpId,
      allowCredentials: [],
      userVerification: 'required',
    });
  }

  /**
   * Signs in with a passkey alone: whoever's credential it is, when its
   * user handle names that account, the authenticator verified the person
   * (a PIN or biometrics: the second factor the password isn't) and the
   * signature and counter check out. Throws `PasskeyRejectedError` otherwise.
   */
  @Transactional()
  async signIn(
    response: AuthenticationResponseJSON,
    expectedChallenge: string,
    now = new Date(),
  ): Promise<{ userId: string; backedUp: boolean }> {
    const factor =
      typeof response.id === 'string'
        ? await this.factors.findOneBy({
            kind: 'webauthn',
            credentialId: response.id,
            confirmedAt: Not(IsNull()),
          })
        : null;
    const handle = response.response?.userHandle;
    if (
      !factor ||
      typeof handle !== 'string' ||
      Buffer.from(handle, 'base64url').toString('utf8') !== factor.userId
    ) {
      throw new PasskeyRejectedError('Not a passkey Pistis knows');
    }
    const backedUp = await this.verify(
      factor,
      response,
      expectedChallenge,
      true,
      now,
    );
    return { userId: factor.userId, backedUp };
  }

  /** Verifies an assertion with `factor`'s key and moves its counter on: whether it's backed up. */
  private async verify(
    factor: UserFactorEntity,
    response: AuthenticationResponseJSON,
    expectedChallenge: string,
    requireUserVerification: boolean,
    now: Date,
  ): Promise<boolean> {
    if (!factor.publicKey || factor.signCount === null) {
      throw new PasskeyRejectedError('Not a passkey');
    }
    let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verified = await verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: this.options.webauthn.origin,
        expectedRPID: this.options.webauthn.rpId,
        credential: {
          id: response.id,
          publicKey: new Uint8Array(factor.publicKey),
          counter: Number(factor.signCount),
          transports: factor.transports ?? [],
        },
        requireUserVerification,
      });
    } catch (error) {
      throw new PasskeyRejectedError(messageOf(error));
    }
    if (!verified.verified) {
      throw new PasskeyRejectedError(
        'The passkey’s signature was not verified',
      );
    }
    const info = verified.authenticationInfo;
    // Only if no one moved the counter on meanwhile (two at once, a clone).
    const used = await this.factors
      .createQueryBuilder()
      .update()
      .set({
        signCount: String(info.newCounter),
        backedUp: info.credentialBackedUp,
        lastUsedAt: now,
      })
      .where('id = :id', { id: factor.id })
      .andWhere('(sign_count = 0 OR sign_count < :counter)', {
        counter: info.newCounter,
      })
      .execute();
    if (!used.affected) {
      throw new PasskeyRejectedError('The passkey’s counter went backwards');
    }
    return info.credentialBackedUp;
  }

  private credentialsOf(userId: string): Promise<UserFactorEntity[]> {
    return this.factors.findBy({
      userId,
      kind: 'webauthn',
      confirmedAt: Not(IsNull()),
    });
  }
}

function descriptor(factor: UserFactorEntity): {
  id: string;
  transports?: string[];
} {
  return {
    id: factor.credentialId ?? '',
    ...(factor.transports?.length ? { transports: factor.transports } : {}),
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

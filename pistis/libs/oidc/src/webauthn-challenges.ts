import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Adapter } from 'oidc-provider';
import { Repository } from 'typeorm';

import { OidcPayloadEntity } from './oidc-payload.entity.js';
import { postgresOidcAdapter } from './postgres-oidc-adapter.js';

/** How long a page's WebAuthn challenge waits for its answer: 5 minutes. */
export const WEBAUTHN_CHALLENGE_SECONDS = 5 * 60;

/** What a challenge is for: signing in, the Security page's sign-in, adding a passkey. */
export type WebAuthnPurpose = 'sign-in' | 'security' | 'register';

/** A challenge for signing in with a passkey alone: for an interaction, not a user. */
const PASSKEY_SIGN_IN = 'passkey-sign-in';

interface StoredChallenge {
  /** The user (`accountId`, so erasing the account deletes it too). */
  accountId?: string;
  /** For a passkey sign-in: the interaction it was given to. */
  interaction?: string;
  purpose: WebAuthnPurpose | typeof PASSKEY_SIGN_IN;
  challenge: string;
}

/**
 * WebAuthn challenges a page was given (`docs/mfa.md`, Passkeys and
 * security keys), in `oidc_payloads` (kind `WebAuthnChallenge`) under a
 * random ID the page posts back: each for one user and one purpose, for 5
 * minutes, and used once (taken, whether or not the answer verifies).
 */
@Injectable()
export class WebAuthnChallenges {
  private readonly store: Adapter;

  constructor(
    @InjectRepository(OidcPayloadEntity)
    payloads: Repository<OidcPayloadEntity>,
  ) {
    this.store = new (postgresOidcAdapter(payloads))('WebAuthnChallenge');
  }

  /** Keeps `challenge` for `userId` and `purpose`; the ID to put in the page. */
  async issue(
    userId: string,
    purpose: WebAuthnPurpose,
    challenge: string,
  ): Promise<string> {
    const id = randomBytes(18).toString('base64url');
    await this.store.upsert(
      id,
      { accountId: userId, purpose, challenge } satisfies StoredChallenge,
      WEBAUTHN_CHALLENGE_SECONDS,
    );
    return id;
  }

  /** The challenge, once, when it's this user's for this purpose; else null. */
  async take(
    id: unknown,
    userId: string,
    purpose: WebAuthnPurpose,
  ): Promise<string | null> {
    const found = await this.takeStored(id);
    return found?.accountId === userId && found.purpose === purpose
      ? found.challenge
      : null;
  }

  /** Keeps a passkey sign-in's challenge for interaction `uid`; the ID to put in the page. */
  async issueForInteraction(uid: string, challenge: string): Promise<string> {
    const id = randomBytes(18).toString('base64url');
    await this.store.upsert(
      id,
      {
        interaction: uid,
        purpose: PASSKEY_SIGN_IN,
        challenge,
      } satisfies StoredChallenge,
      WEBAUTHN_CHALLENGE_SECONDS,
    );
    return id;
  }

  /** A passkey sign-in's challenge, once, when it was given to interaction `uid`; else null. */
  async takeForInteraction(id: unknown, uid: string): Promise<string | null> {
    const found = await this.takeStored(id);
    return found?.interaction === uid && found.purpose === PASSKEY_SIGN_IN
      ? found.challenge
      : null;
  }

  private async takeStored(
    id: unknown,
  ): Promise<(Partial<StoredChallenge> & { challenge: string }) | null> {
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return null;
    const found = (await this.store.find(id)) as
      Partial<StoredChallenge> | undefined;
    if (!found) return null;
    await this.store.destroy(id);
    return typeof found.challenge === 'string'
      ? { ...found, challenge: found.challenge }
      : null;
  }
}

/** A passkey's answer as the page posted it (JSON), or null when it isn't one. */
export function credentialFrom<T>(value: unknown): T | null {
  if (typeof value !== 'string' || value.length > 16_384) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { id?: unknown }).id === 'string' &&
      typeof (parsed as { response?: unknown }).response === 'object'
      ? (parsed as T)
      : null;
  } catch {
    return null;
  }
}

import { Injectable } from '@nestjs/common';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';

import {
  PasskeyRejectedError,
  PasskeysService,
  type PasskeyRegistered,
  type SecondFactorResult,
} from '@pistis/users';

import {
  credentialFrom,
  WebAuthnChallenges,
  type WebAuthnPurpose,
} from './webauthn-challenges.js';

/** What a page needs to offer a passkey: the options and its challenge's ID. */
export interface PasskeyPrompt {
  options: unknown;
  challengeId: string;
}

/**
 * WebAuthn's two ceremonies as Pistis's pages run them (`docs/mfa.md`,
 * Passkeys and security keys): options for the page with a challenge kept
 * once (`WebAuthnChallenges`), and the page's answer checked against it
 * (`PasskeysService`). Used by the sign-in's second-factor step
 * (`SecondFactorSignIn`) and the Security page.
 */
@Injectable()
export class PasskeyCeremonies {
  constructor(
    private readonly passkeys: PasskeysService,
    private readonly challenges: WebAuthnChallenges,
  ) {}

  /** A prompt to sign in with one of the user's passkeys, or null when they have none. */
  async authenticationPrompt(
    userId: string,
    purpose: Extract<WebAuthnPurpose, 'sign-in' | 'security'>,
  ): Promise<PasskeyPrompt | null> {
    const options = await this.passkeys.authenticationOptions(userId);
    if (!options) return null;
    return {
      options,
      challengeId: await this.challenges.issue(
        userId,
        purpose,
        options.challenge,
      ),
    };
  }

  /** Checks a passkey's answer to the challenge the page was given; null when it fails. */
  async authenticate(
    userId: string,
    credential: unknown,
    challengeId: unknown,
    purpose: Extract<WebAuthnPurpose, 'sign-in' | 'security'>,
  ): Promise<SecondFactorResult | null> {
    const response = credentialFrom<AuthenticationResponseJSON>(credential);
    const challenge = await this.challenges.take(challengeId, userId, purpose);
    if (!response || !challenge) return null;
    try {
      return await this.passkeys.authenticate(userId, response, challenge);
    } catch (error) {
      if (error instanceof PasskeyRejectedError) return null;
      throw error;
    }
  }

  /** A prompt to sign in with a passkey alone, on interaction `uid` (`docs/mfa.md`, step 6). */
  async signInPrompt(uid: string): Promise<PasskeyPrompt> {
    const options = await this.passkeys.passkeySignInOptions();
    return {
      options,
      challengeId: await this.challenges.issueForInteraction(
        uid,
        options.challenge,
      ),
    };
  }

  /** Whose passkey answered interaction `uid`'s challenge; null when it fails. */
  async signIn(
    uid: string,
    credential: unknown,
    challengeId: unknown,
  ): Promise<{ userId: string; backedUp: boolean } | null> {
    const response = credentialFrom<AuthenticationResponseJSON>(credential);
    const challenge = await this.challenges.takeForInteraction(
      challengeId,
      uid,
    );
    if (!response || !challenge) return null;
    try {
      return await this.passkeys.signIn(response, challenge);
    } catch (error) {
      if (error instanceof PasskeyRejectedError) return null;
      throw error;
    }
  }

  /** A prompt to add a passkey or security key (`userName` labels it in the authenticator). */
  async registrationPrompt(
    userId: string,
    userName: string,
  ): Promise<PasskeyPrompt> {
    const options = await this.passkeys.registrationOptions(userId, userName);
    return {
      options,
      challengeId: await this.challenges.issue(
        userId,
        'register',
        options.challenge,
      ),
    };
  }

  /** Registers the page's new credential as `name`; null when it doesn't verify. */
  async register(
    userId: string,
    name: string,
    credential: unknown,
    challengeId: unknown,
  ): Promise<PasskeyRegistered | null> {
    const response = credentialFrom<RegistrationResponseJSON>(credential);
    const challenge = await this.challenges.take(
      challengeId,
      userId,
      'register',
    );
    if (!response || !challenge) return null;
    try {
      return await this.passkeys.register(userId, name, response, challenge);
    } catch (error) {
      if (error instanceof PasskeyRejectedError) return null;
      throw error;
    }
  }
}

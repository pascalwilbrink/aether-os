import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EmailSender, type EmailMessage, Transactional } from '@pistis/core';

import type { UserResponse } from './dto/user.response.js';
import {
  EmailTokenEntity,
  type EmailTokenPurpose,
} from './email-token.entity.js';
import {
  hashEmailToken,
  isEmailToken,
  newEmailToken,
  passwordResetEmail,
  sameAddress,
  verificationEmail,
} from './email-tokens.js';
import {
  normalizeLogin,
  PASSWORD_PROVIDER,
  PasswordsService,
} from './passwords.service.js';
import { UserProvidersService } from './user-providers.service.js';
import { EmailLinkInvalidError } from './users.errors.js';
import { UsersService, type VerifiedUser } from './users.service.js';

/** How often an email is tried, and how long to wait between tries (times the try). */
const SEND_ATTEMPTS = 3;
const SEND_RETRY_DELAY_MS = 2000;

export const ACCOUNT_EMAILS_OPTIONS = Symbol('ACCOUNT_EMAILS_OPTIONS');

export interface AccountEmailsOptions {
  /** Where Pistis's pages are reachable from outside: the issuer without `/oidc`. */
  baseUrl: string;
  verificationTtlSeconds: number;
  resetTtlSeconds: number;
}

/** What a request for an email came to: for logs and tests, never shown to the person. */
export type EmailRequestOutcome =
  'sent' | 'unknown' | 'no-address' | 'already-verified' | 'disabled';

/**
 * Verifying addresses and resetting passwords of Pistis's own password
 * users, with single-use links emailed to their address (CLAUDE.md,
 * Verifying addresses and resetting passwords).
 *
 * - **Verification:** a link to the user's current address; opening it
 *   records the address as verified on their password identity, so
 *   `VerifiedEmails` counts it and `user.updated` carries
 *   `emailVerified: true` (Polis then grants waiting invitations).
 * - **Reset:** found by login only, never by email address
 *   (`../docs/identity.md`); the link goes to the user's address and sets a
 *   new password. It proves the address too, so it verifies it.
 *
 * A link works once, until it expires, and only while the user's address is
 * the one it went to; a new link of the same kind replaces the earlier
 * unused ones. Callers never tell a person which logins exist: the outcome
 * is for logs and tests.
 */
@Injectable()
export class AccountEmailsService {
  private readonly logger = new Logger(AccountEmailsService.name);

  constructor(
    @InjectRepository(EmailTokenEntity)
    private readonly tokens: Repository<EmailTokenEntity>,
    private readonly users: UsersService,
    private readonly providers: UserProvidersService,
    private readonly passwords: PasswordsService,
    private readonly sender: EmailSender,
    @Inject(ACCOUNT_EMAILS_OPTIONS)
    private readonly options: AccountEmailsOptions,
  ) {}

  /**
   * Emails a link to verify the user's current address, when they have a
   * password identity, an address that isn't verified yet, and are active.
   */
  async requestVerification(userId: string): Promise<EmailRequestOutcome> {
    const user = await this.users.findWithVerification(userId);
    if (user.status !== 'active') return 'disabled';
    if (!user.email) return 'no-address';
    if (user.emailVerified) return 'already-verified';
    if (!(await this.providers.findForUser(userId, PASSWORD_PROVIDER))) {
      // Addresses of external identities are verified by their provider.
      return 'unknown';
    }
    const token = await this.issue(user, 'verify_email');
    const message = verificationEmail({
      displayName: user.displayName,
      link: this.link('/account/verify-email/confirm', token),
      hours: Math.round(this.options.verificationTtlSeconds / 3600),
    });
    this.deliver(user.id, { to: user.email, ...message });
    return 'sent';
  }

  /** The same, for the password user with this login. */
  async requestVerificationByLogin(
    login: string,
  ): Promise<EmailRequestOutcome> {
    const identity = await this.providers.findByIdentity(
      PASSWORD_PROVIDER,
      normalizeLogin(login),
    );
    return identity ? this.requestVerification(identity.userId) : 'unknown';
  }

  /** Opens a verification link: the user, their address now verified. */
  @Transactional()
  async confirmVerification(token: unknown): Promise<UserResponse> {
    const { entity, user } = await this.redeem(token, 'verify_email');
    await this.markVerified(user.id, entity.email);
    return this.users.findById(user.id);
  }

  /**
   * Emails a link to reset the password of the password user with this
   * login, to their address (none without one, or for a disabled user).
   */
  async requestPasswordReset(login: string): Promise<EmailRequestOutcome> {
    const identity = await this.providers.findByIdentity(
      PASSWORD_PROVIDER,
      normalizeLogin(login),
    );
    if (!identity) return 'unknown';
    const user = await this.users.findById(identity.userId);
    if (user.status !== 'active') return 'disabled';
    if (!user.email) return 'no-address';
    const token = await this.issue(user, 'reset_password');
    const message = passwordResetEmail({
      displayName: user.displayName,
      link: this.link('/account/reset-password', token),
      minutes: Math.round(this.options.resetTtlSeconds / 60),
    });
    this.deliver(user.id, { to: user.email, ...message });
    return 'sent';
  }

  /**
   * Sets a new password with a reset link; the address it went to is
   * verified too. Returns the user and their login (to clear its failed
   * sign-ins).
   */
  @Transactional()
  async resetPassword(
    token: string,
    password: string,
  ): Promise<{ user: UserResponse; login: string }> {
    const { entity, user } = await this.redeem(token, 'reset_password');
    await this.passwords.change(user.id, { password });
    if (!user.emailVerified) {
      await this.markVerified(user.id, entity.email);
    }
    const identity = await this.providers.findForUser(
      user.id,
      PASSWORD_PROVIDER,
    );
    return {
      user: await this.users.findById(user.id),
      login: identity!.subject,
    };
  }

  /** Whether a link would work now, for the page that opens it (nothing is used). */
  /** Deletes the user's links, used or not (an erased account). */
  @Transactional()
  async forget(userId: string): Promise<void> {
    await this.tokens.delete({ userId });
  }

  async isUsable(token: unknown, purpose: EmailTokenPurpose): Promise<boolean> {
    try {
      await this.find(token, purpose);
      return true;
    } catch (error) {
      if (error instanceof EmailLinkInvalidError) return false;
      throw error;
    }
  }

  /**
   * Emails the user a notice about their account (a second factor added or
   * removed, a recovery code used: `docs/mfa.md`), in the background like
   * the links; nothing when they have no address.
   */
  notify(
    user: { id: string; email: string | null },
    message: { subject: string; text: string },
  ): void {
    if (!user.email) return;
    this.deliver(user.id, { to: user.email, ...message });
  }

  /**
   * Sends an email in the background, retrying a few times: the page
   * answers at once, so a login that exists doesn't take longer to answer
   * than one that doesn't, and an SMTP server that's down never shows. A
   * send that still fails is logged; the person can ask for another link.
   */
  private deliver(userId: string, message: EmailMessage): void {
    void this.sendWithRetries(message).catch((error: unknown) =>
      this.logger.error(
        `Couldn't send user ${userId} an email: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }

  private async sendWithRetries(message: EmailMessage): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.sender.send(message);
        return;
      } catch (error) {
        if (attempt >= SEND_ATTEMPTS) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, SEND_RETRY_DELAY_MS * attempt),
        );
      }
    }
  }

  /** A new link's token, replacing the user's earlier ones of the purpose (used or not). */
  @Transactional()
  private async issue(
    user: UserResponse,
    purpose: EmailTokenPurpose,
  ): Promise<string> {
    const token = newEmailToken();
    const now = new Date();
    const ttl =
      purpose === 'verify_email'
        ? this.options.verificationTtlSeconds
        : this.options.resetTtlSeconds;
    await this.tokens.delete({ userId: user.id, purpose });
    await this.tokens.insert({
      id: uuidv7(),
      userId: user.id,
      purpose,
      tokenHash: hashEmailToken(token),
      email: user.email!.trim().toLowerCase(),
      expiresAt: new Date(now.getTime() + ttl * 1000),
      usedAt: null,
      createdAt: now,
    });
    this.logger.log(`Emailing a ${purpose} link to user ${user.id}`);
    return token;
  }

  /** The token's row and user, if it works now; `EMAIL_LINK_INVALID` otherwise. */
  private async find(
    token: unknown,
    purpose: EmailTokenPurpose,
  ): Promise<{ entity: EmailTokenEntity; user: VerifiedUser }> {
    if (!isEmailToken(token)) throw new EmailLinkInvalidError();
    const entity = await this.tokens.findOneBy({
      tokenHash: hashEmailToken(token),
      purpose,
    });
    if (!entity || entity.usedAt || entity.expiresAt <= new Date()) {
      throw new EmailLinkInvalidError();
    }
    const user = await this.users.findWithVerification(entity.userId);
    // Sent to an address the user no longer has, or to a disabled user.
    if (user.status !== 'active' || !sameAddress(user.email, entity.email)) {
      throw new EmailLinkInvalidError();
    }
    return { entity, user };
  }

  /** Marks a link used, once: two requests with it at once, one wins. */
  private async redeem(
    token: unknown,
    purpose: EmailTokenPurpose,
  ): Promise<{ entity: EmailTokenEntity; user: VerifiedUser }> {
    const found = await this.find(token, purpose);
    const result = await this.tokens.update(
      { id: found.entity.id, usedAt: IsNull() },
      { usedAt: new Date() },
    );
    if (!result.affected) throw new EmailLinkInvalidError();
    return found;
  }

  private async markVerified(userId: string, email: string): Promise<void> {
    const identity = await this.providers.findForUser(
      userId,
      PASSWORD_PROVIDER,
    );
    if (identity) {
      await this.providers.recordVerifiedEmail(identity.id, email);
    }
  }

  private link(path: string, token: string): string {
    return `${this.options.baseUrl}${path}?token=${token}`;
  }
}

/** Where Pistis's pages are, from its issuer (`…/oidc`). */
export function pagesBaseUrl(issuer: string): string {
  return issuer.replace(/\/+$/, '').replace(/\/oidc$/, '');
}

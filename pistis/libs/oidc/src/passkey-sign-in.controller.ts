import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { Public } from '@pistis/core';
import { UsersService } from '@pistis/users';

import { InteractionErrorFilter } from './interaction-error.filter.js';
import {
  clientAddress,
  signedIn,
  waitText,
} from './interactions.controller.js';
import { OidcProviderService } from './oidc-provider.service.js';
import { PasskeyCeremonies } from './passkey-ceremonies.js';
import { passkeySignInPage } from './pages.js';
import { RateLimits } from './rate-limits.js';

/**
 * Signing in with a passkey alone (`docs/mfa.md`, step 6): no login and no
 * password, a discoverable credential whose user handle names the account,
 * the device verifying the person (user verification required), so the
 * sign-in counts as two factors (`hwk mfa` or `swk mfa`) and meets any
 * organization's requirement. The challenge belongs to the interaction and
 * is used once; failures count against the address like wrong passwords.
 * The person keeps their password: this is another way in, not a
 * replacement (open question 1).
 */
@Controller('interaction')
@UseFilters(InteractionErrorFilter)
@Public()
export class PasskeySignInController {
  constructor(
    private readonly oidc: OidcProviderService,
    private readonly passkeys: PasskeyCeremonies,
    private readonly users: UsersService,
    private readonly limits: RateLimits,
  ) {}

  @Get(':uid/passkey')
  async show(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    // Throws unless this browser holds interaction `uid`.
    await this.oidc.provider.interactionDetails(req, res);
    await this.answer(uid, res, 200);
  }

  @Post(':uid/passkey')
  async signIn(
    @Param('uid') uid: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.oidc.provider.interactionDetails(req, res);
    const address = clientAddress(req);
    const allowed = await this.limits.addressAllowed(address);
    if (!allowed.allowed) {
      res.set('Retry-After', String(allowed.retryAfterSeconds));
      await this.answer(
        uid,
        res,
        429,
        `Too many failed sign-in attempts. Try again in ${waitText(allowed.retryAfterSeconds)}.`,
      );
      return;
    }
    const result = await this.passkeys.signIn(
      uid,
      body.credential,
      body.challengeId,
    );
    if (!result) {
      await this.limits.addressFailed(address);
      await this.answer(
        uid,
        res,
        401,
        "That passkey didn't sign you in. Try again, or sign in with your password.",
      );
      return;
    }
    const user = await this.users.findById(result.userId);
    if (user.status !== 'active') {
      await this.answer(uid, res, 401, 'This account is disabled.');
      return;
    }
    await this.users.recordSignIn(user.id, new Date());
    await this.oidc.provider.interactionFinished(
      req,
      res,
      signedIn(user.id, { method: 'passkey', provider: null }, [
        result.backedUp ? 'swk' : 'hwk',
        'mfa',
      ]),
      { mergeWithLastSubmission: false },
    );
  }

  /** The page with a fresh challenge for this interaction. */
  private async answer(
    uid: string,
    res: Response,
    status: number,
    error?: string,
  ): Promise<void> {
    res
      .status(status)
      .set('Cache-Control', 'no-store')
      .type('html')
      .send(
        passkeySignInPage(uid, {
          passkey: await this.passkeys.signInPrompt(uid),
          error,
        }),
      );
  }
}

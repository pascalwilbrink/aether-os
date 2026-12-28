import {
  Body,
  Controller,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';

import { Public } from '@pistis/core';
import {
  InvalidSecondFactorError,
  MfaService,
  TotpSetupExpiredError,
  type TotpSetup,
} from '@pistis/users';

import { InteractionErrorFilter } from './interaction-error.filter.js';
import { signedIn } from './interactions.controller.js';
import { OidcProviderService } from './oidc-provider.service.js';
import { PasskeyCeremonies } from './passkey-ceremonies.js';
import { mfaSetupPage, recoveryCodesPage, totpSetupPage } from './pages.js';
import {
  SecondFactorSignIn,
  type PendingSecondFactor,
} from './second-factor-sign-in.js';

const zId = z.uuid();

/**
 * Setting up a second factor while signing in, when the sign-in needs one
 * and the person has none (`docs/mfa.md`, Signing in: "must add one"): a
 * passkey or security key, or an authenticator app, within the same
 * interaction and its pending sign-in, right after a fresh first factor.
 * The recovery codes are shown once, then the sign-in finishes with the new
 * factor in its `amr`.
 */
@Controller('interaction')
@UseFilters(InteractionErrorFilter)
@Public()
export class MfaSetupController {
  constructor(
    private readonly oidc: OidcProviderService,
    private readonly secondFactor: SecondFactorSignIn,
    private readonly mfa: MfaService,
    private readonly passkeys: PasskeyCeremonies,
  ) {}

  /** An authenticator app: its QR code and key. */
  @Post(':uid/setup/totp')
  async startTotp(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const pending = await this.pending(uid, req, res);
    if (!pending) return;
    const setup = await this.mfa.startTotp(
      pending.accountId,
      'Authenticator app',
      await this.secondFactor.accountLabel(pending.accountId),
    );
    send(res, 200, await this.totpPage(uid, setup));
  }

  @Post(':uid/setup/totp/:factorId/confirm')
  async confirmTotp(
    @Param('uid') uid: string,
    @Param('factorId') factorId: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const pending = await this.pending(uid, req, res);
    if (!pending) return;
    const userId = pending.accountId;
    const code = typeof body.code === 'string' ? body.code.slice(0, 64) : '';
    try {
      if (!zId.safeParse(factorId).success) throw new TotpSetupExpiredError();
      const codes = await this.mfa.confirmTotp(userId, factorId, code);
      await this.added(uid, pending, ['otp', 'mfa'], codes, res);
    } catch (error) {
      if (error instanceof InvalidSecondFactorError) {
        const setup = await this.mfa.pendingTotp(
          userId,
          factorId,
          await this.secondFactor.accountLabel(userId),
        );
        send(
          res,
          400,
          await this.totpPage(uid, setup, {
            error:
              "That code didn't work. Check the app's clock, and enter the code it shows now.",
          }),
        );
        return;
      }
      if (error instanceof TotpSetupExpiredError) {
        send(
          res,
          410,
          mfaSetupPage(uid, {
            passkey: await this.secondFactor.setupPrompt(userId),
            error: 'Adding that app took too long. Start again.',
          }),
        );
        return;
      }
      throw error;
    }
  }

  /** A passkey or security key: the page's answer to the browser's prompt. */
  @Post(':uid/setup/passkey')
  async registerPasskey(
    @Param('uid') uid: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const pending = await this.pending(uid, req, res);
    if (!pending) return;
    const added = await this.passkeys.register(
      pending.accountId,
      'Passkey',
      body.credential,
      body.challengeId,
    );
    if (!added) {
      send(
        res,
        400,
        mfaSetupPage(uid, {
          passkey: await this.secondFactor.setupPrompt(pending.accountId),
          error: "That passkey couldn't be added. Try again, or use an app.",
        }),
      );
      return;
    }
    await this.added(
      uid,
      pending,
      [added.backedUp ? 'swk' : 'hwk', 'mfa'],
      added.recoveryCodes,
      res,
    );
  }

  /** After the recovery codes: the sign-in finishes with the new factor. */
  @Post(':uid/setup/done')
  async done(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const pending = await this.pending(uid, req, res, true);
    if (!pending?.added) return;
    await this.finish(uid, pending, pending.added, req, res);
  }

  /** The factor is added: the recovery codes once, or straight on without any. */
  private async added(
    uid: string,
    pending: PendingSecondFactor,
    factorAmr: string[],
    codes: string[] | null,
    res: Response,
  ): Promise<void> {
    const amr = [
      ...(pending.first.method === 'password' ? ['pwd'] : ['fed']),
      ...factorAmr,
    ];
    await this.secondFactor.factorAdded(uid, pending, amr);
    if (!codes) {
      // Someone else's tab added the first one: nothing new to show.
      res.redirect(303, `/interaction/${encodeURIComponent(uid)}`);
      return;
    }
    send(
      res,
      200,
      recoveryCodesPage(
        codes,
        'Two-step sign-in is on: you’ll use it every time you sign in.',
        `/interaction/${encodeURIComponent(uid)}/setup/done`,
      ),
    );
  }

  private async finish(
    uid: string,
    pending: PendingSecondFactor,
    amr: string[],
    req: Request,
    res: Response,
  ): Promise<void> {
    await this.secondFactor.end(uid);
    await this.oidc.provider.interactionFinished(
      req,
      res,
      signedIn(pending.accountId, pending.first, amr),
      { mergeWithLastSubmission: false },
    );
  }

  /**
   * The interaction's pending sign-in that sets up a factor (only the
   * browser holding the interaction gets here); otherwise back to the
   * interaction's page, which says where it stands.
   */
  private async pending(
    uid: string,
    req: Request,
    res: Response,
    added = false,
  ): Promise<PendingSecondFactor | undefined> {
    await this.oidc.provider.interactionDetails(req, res);
    const pending = await this.secondFactor.find(uid);
    if (!pending?.setup || Boolean(pending.added) !== added) {
      res.redirect(303, `/interaction/${encodeURIComponent(uid)}`);
      return undefined;
    }
    return pending;
  }

  private async totpPage(
    uid: string,
    setup: TotpSetup,
    options: { error?: string } = {},
  ): Promise<string> {
    const base = `/interaction/${encodeURIComponent(uid)}`;
    return totpSetupPage({
      factorId: setup.factorId,
      name: setup.name,
      secret: setup.secret,
      qrSvg: await QRCode.toString(setup.uri, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
      }),
      action: `${base}/setup/totp/${setup.factorId}/confirm`,
      cancel: base,
      ...options,
    });
  }
}

function send(res: Response, status: number, html: string): void {
  res.status(status).set('Cache-Control', 'no-store').type('html').send(html);
}

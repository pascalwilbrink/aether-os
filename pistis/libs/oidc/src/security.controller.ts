import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';

import { Public } from '@pistis/core';
import {
  InvalidSecondFactorError,
  MfaService,
  PasswordsService,
  TotpSetupExpiredError,
  type TotpSetup,
  UsersService,
} from '@pistis/users';

import { type AccountSession, AccountSessions } from './account-sessions.js';
import { clientAddress } from './interactions.controller.js';
import {
  recoveryCodesPage,
  securityCodePage,
  securityPage,
  securitySignInPage,
  totpSetupPage,
} from './pages.js';
import { RateLimits } from './rate-limits.js';

type Form = Record<string, unknown>;

const zSignIn = z.object({
  login: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(256),
});
const zName = z.string().trim().min(1).max(64);
const zId = z.uuid();

const SIGN_IN_AGAIN = 'Sign in again to make changes.';

/**
 * Pistis's Security page (`/account/security`, `docs/mfa.md`, Managing
 * factors), for password users: their authenticator apps (add, remove) and
 * recovery codes (made again). It signs in on its own form (password, then
 * the second factor when there is one; counted like the sign-in page's) to
 * a session of its own (`AccountSessions`); changes need that sign-in to be
 * under 5 minutes old. Every change is emailed to the person
 * (`MfaService`). Plain HTML forms, outside `/v1`.
 */
@Controller('account/security')
@Public()
export class SecurityController {
  constructor(
    private readonly sessions: AccountSessions,
    private readonly passwords: PasswordsService,
    private readonly users: UsersService,
    private readonly mfa: MfaService,
    private readonly limits: RateLimits,
  ) {}

  @Get()
  async show(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = this.sessions.read(req);
    if (!session) {
      send(res, 200, securitySignInPage());
      return;
    }
    if (!session.complete) {
      send(res, 200, securityCodePage({ csrf: this.sessions.csrf(session) }));
      return;
    }
    await this.dashboard(res, 200, session);
  }

  @Post('login')
  async login(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const form = zSignIn.safeParse(body);
    if (!form.success) {
      send(
        res,
        400,
        securitySignInPage({ error: 'Enter your login and password.' }),
      );
      return;
    }
    const { login, password } = form.data;
    const address = clientAddress(req);
    const allowed = await this.limits.signInAllowed(address, login);
    if (!allowed.allowed) {
      res.set('Retry-After', String(allowed.retryAfterSeconds));
      send(
        res,
        429,
        securitySignInPage({
          error: 'Too many failed attempts. Try again later.',
          login,
        }),
      );
      return;
    }
    const identity = await this.passwords.verify(login, password);
    if (!identity) {
      await this.limits.signInFailed(address, login);
      send(
        res,
        401,
        securitySignInPage({
          error: 'The login or password is wrong.',
          login,
        }),
      );
      return;
    }
    await this.limits.signInSucceeded(login);
    const user = await this.users.findById(identity.userId);
    if (user.status !== 'active') {
      send(
        res,
        401,
        securitySignInPage({ error: 'This account is disabled.', login }),
      );
      return;
    }
    if (!user.mfaEnabled) {
      this.sessions.start(res, user.id, true);
      res.redirect(303, '/account/security');
      return;
    }
    const codes = await this.limits.secondFactorAllowed(user.id);
    if (!codes.allowed) {
      res.set('Retry-After', String(codes.retryAfterSeconds));
      send(
        res,
        429,
        securitySignInPage({
          error: 'Too many wrong codes. Try again later.',
          login,
        }),
      );
      return;
    }
    const session = this.sessions.start(res, user.id, false);
    send(res, 200, securityCodePage({ csrf: this.sessions.csrf(session) }));
  }

  @Post('second-factor')
  async secondFactor(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = this.sessions.read(req);
    if (!session || session.complete) {
      res.redirect(303, '/account/security');
      return;
    }
    if (!this.sessions.checkCsrf(session, body.csrf)) {
      this.signInAgain(res, 403);
      return;
    }
    const allowed = await this.limits.secondFactorAllowed(session.userId);
    const code = typeof body.code === 'string' ? body.code.slice(0, 64) : '';
    const result =
      allowed.allowed && code
        ? await this.mfa.verify(session.userId, code)
        : null;
    if (!result) {
      const more =
        allowed.allowed &&
        (await this.limits.secondFactorFailed(
          clientAddress(req),
          session.userId,
        ));
      if (!more) {
        this.sessions.end(res);
        send(
          res,
          429,
          securitySignInPage({
            error: 'Too many wrong codes. Try again later.',
          }),
        );
        return;
      }
      send(
        res,
        401,
        securityCodePage({
          csrf: this.sessions.csrf(session),
          error: "That code didn't work. Try the newest one from your app.",
        }),
      );
      return;
    }
    await this.limits.secondFactorSucceeded(session.userId);
    this.sessions.start(res, session.userId, true);
    res.redirect(303, '/account/security');
  }

  /** Starts adding an authenticator app: its QR code and key. */
  @Post('totp')
  async addTotp(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = this.freshSession(req, res, body);
    if (!session) return;
    const name = zName.safeParse(body.name);
    if (!name.success) {
      await this.dashboard(res, 400, session, {
        error: 'Name the app, so you can tell it from others.',
      });
      return;
    }
    const setup = await this.mfa.startTotp(
      session.userId,
      name.data,
      await this.accountLabel(session.userId),
    );
    send(res, 200, await this.setupPage(session, setup));
  }

  /** Confirms the app with a code it shows; the first one's recovery codes are shown once. */
  @Post('totp/:factorId/confirm')
  async confirmTotp(
    @Param('factorId') factorId: string,
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = this.freshSession(req, res, body);
    if (!session) return;
    const code = typeof body.code === 'string' ? body.code : '';
    try {
      if (!zId.safeParse(factorId).success) throw new TotpSetupExpiredError();
      const codes = await this.mfa.confirmTotp(session.userId, factorId, code);
      if (codes) {
        send(
          res,
          200,
          recoveryCodesPage(
            codes,
            'Two-step sign-in is on: signing in asks for a code from your app after your password.',
          ),
        );
        return;
      }
      await this.dashboard(res, 200, session, {
        notice: 'The app is added.',
      });
    } catch (error) {
      if (error instanceof InvalidSecondFactorError) {
        const setup = await this.mfa.pendingTotp(
          session.userId,
          factorId,
          await this.accountLabel(session.userId),
        );
        send(
          res,
          400,
          await this.setupPage(session, setup, {
            error:
              "That code didn't work. Check the app's clock, and enter the code it shows now.",
          }),
        );
        return;
      }
      if (error instanceof TotpSetupExpiredError) {
        await this.dashboard(res, 410, session, {
          error: 'Adding that app took too long. Start again.',
        });
        return;
      }
      throw error;
    }
  }

  @Post('factors/:factorId/remove')
  async remove(
    @Param('factorId') factorId: string,
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = this.freshSession(req, res, body);
    if (!session) return;
    const removed =
      zId.safeParse(factorId).success &&
      (await this.mfa.remove(session.userId, factorId));
    await this.dashboard(
      res,
      removed ? 200 : 404,
      session,
      removed
        ? { notice: 'The app is removed.' }
        : { error: 'That app is gone already.' },
    );
  }

  @Post('recovery-codes')
  async recoveryCodes(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = this.freshSession(req, res, body);
    if (!session) return;
    const codes = await this.mfa.regenerateRecoveryCodes(session.userId);
    if (!codes) {
      await this.dashboard(res, 409, session, {
        error: 'Add an authenticator app first.',
      });
      return;
    }
    send(
      res,
      200,
      recoveryCodesPage(codes, 'Your earlier recovery codes no longer work.'),
    );
  }

  @Post('logout')
  logout(@Res() res: Response): void {
    this.sessions.end(res);
    res.redirect(303, '/account/security');
  }

  /**
   * The session, when it's complete, its form's `csrf` matches and its
   * sign-in is under 5 minutes old; otherwise the sign-in page (answered).
   */
  private freshSession(
    req: Request,
    res: Response,
    body: Form,
  ): AccountSession | null {
    const session = this.sessions.read(req);
    if (!session || !session.complete) {
      this.signInAgain(res, 401);
      return null;
    }
    if (!this.sessions.checkCsrf(session, body.csrf)) {
      this.signInAgain(res, 403);
      return null;
    }
    if (!this.sessions.isFresh(session)) {
      this.signInAgain(res, 401);
      return null;
    }
    return session;
  }

  private signInAgain(res: Response, status: number): void {
    this.sessions.end(res);
    send(res, status, securitySignInPage({ notice: SIGN_IN_AGAIN }));
  }

  private async dashboard(
    res: Response,
    status: number,
    session: AccountSession,
    messages: { error?: string; notice?: string } = {},
  ): Promise<void> {
    const user = await this.users.findById(session.userId);
    if (user.status !== 'active') {
      this.sessions.end(res);
      send(res, 401, securitySignInPage());
      return;
    }
    const factors = await this.mfa.list(session.userId);
    send(
      res,
      status,
      securityPage({
        csrf: this.sessions.csrf(session),
        displayName: user.displayName,
        factors: factors.items,
        recoveryCodesLeft: factors.recoveryCodesLeft,
        ...messages,
      }),
    );
  }

  private async setupPage(
    session: AccountSession,
    setup: TotpSetup,
    options: { error?: string } = {},
  ): Promise<string> {
    return totpSetupPage({
      csrf: this.sessions.csrf(session),
      factorId: setup.factorId,
      name: setup.name,
      secret: setup.secret,
      qrSvg: await QRCode.toString(setup.uri, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
      }),
      ...options,
    });
  }

  /** How the app labels the account: its email address, else its name. */
  private async accountLabel(userId: string): Promise<string> {
    const user = await this.users.findById(userId);
    return user.email ?? user.displayName;
  }
}

function send(res: Response, status: number, html: string): void {
  res
    .status(status)
    .set('Cache-Control', 'no-store')
    .set('Referrer-Policy', 'no-referrer')
    .type('html')
    .send(html);
}

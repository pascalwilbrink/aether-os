import {
  Body,
  Controller,
  Get,
  Logger,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { Public, zPassword } from '@pistis/core';
import { AccountEmailsService, EmailLinkInvalidError } from '@pistis/users';

import { clientAddress } from './interactions.controller.js';
import {
  accountMessagePage,
  emailRequestedPage,
  forgotPasswordPage,
  resetPasswordPage,
  safeReturnPath,
  verifyEmailConfirmPage,
  verifyEmailRequestPage,
} from './pages.js';
import { RateLimits } from './rate-limits.js';

type Form = Record<string, unknown>;

const zLoginForm = z.object({ login: z.string().trim().min(1).max(320) });
const zToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const LINK_DID_NOT_WORK =
  'This link has expired, was already used, or was sent to an address the account no longer has. Ask for a new one.';

/**
 * Pistis's account pages for password users (CLAUDE.md, Verifying addresses
 * and resetting passwords), outside `/v1` like the sign-in page: ask for a
 * password reset link or a link verifying the address, and open either.
 * Plain HTML forms. Asking never says whether a login exists; links are
 * used by a button (`POST`), never by opening them, since mail scanners
 * open links on their own.
 */
@Controller('account')
@Public()
export class AccountController {
  private readonly logger = new Logger(AccountController.name);

  constructor(
    private readonly emails: AccountEmailsService,
    private readonly limits: RateLimits,
  ) {}

  @Get('forgot-password')
  forgotPassword(@Query('return') returnTo: unknown, @Res() res: Response) {
    send(res, 200, forgotPasswordPage({ returnTo: safeReturnPath(returnTo) }));
  }

  @Post('forgot-password')
  async requestReset(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const returnTo = safeReturnPath(body.return);
    const form = zLoginForm.safeParse(body);
    if (!form.success) {
      send(
        res,
        400,
        forgotPasswordPage({ error: 'Enter your login.', returnTo }),
      );
      return;
    }
    const login = form.data.login;
    if (!(await this.allowed(req, res, login))) {
      send(res, 429, forgotPasswordPage({ error: TOO_MANY, login, returnTo }));
      return;
    }
    const outcome = await this.emails.requestPasswordReset(login);
    this.logger.log(`Password reset requested: ${outcome}`);
    send(res, 200, emailRequestedPage('reset', returnTo));
  }

  @Get('reset-password')
  async resetPassword(@Query('token') token: unknown, @Res() res: Response) {
    if (!(await this.emails.isUsable(token, 'reset_password'))) {
      send(res, 410, linkDidNotWork('/account/forgot-password'));
      return;
    }
    send(res, 200, resetPasswordPage({ token: token as string }));
  }

  @Post('reset-password')
  async setPassword(@Body() body: Form, @Res() res: Response): Promise<void> {
    const token = zToken.safeParse(body.token);
    if (!token.success) {
      send(res, 410, linkDidNotWork('/account/forgot-password'));
      return;
    }
    const password = zPassword.safeParse(body.password);
    if (!password.success) {
      send(
        res,
        400,
        resetPasswordPage({
          token: token.data,
          error: 'The password needs 12 to 256 characters.',
        }),
      );
      return;
    }
    if (body.confirm !== password.data) {
      send(
        res,
        400,
        resetPasswordPage({
          token: token.data,
          error: "The two passwords aren't the same.",
        }),
      );
      return;
    }
    try {
      const { login } = await this.emails.resetPassword(
        token.data,
        password.data,
      );
      // A login locked by failed attempts is open again for its owner.
      await this.limits.signInSucceeded(login);
      send(
        res,
        200,
        accountMessagePage(
          'Your password is set',
          'Sign in with your new password from the application you were using.',
        ),
      );
    } catch (error) {
      if (!(error instanceof EmailLinkInvalidError)) throw error;
      send(res, 410, linkDidNotWork('/account/forgot-password'));
    }
  }

  @Get('verify-email')
  verifyEmail(@Query('return') returnTo: unknown, @Res() res: Response) {
    send(
      res,
      200,
      verifyEmailRequestPage({ returnTo: safeReturnPath(returnTo) }),
    );
  }

  @Post('verify-email')
  async requestVerification(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const returnTo = safeReturnPath(body.return);
    const form = zLoginForm.safeParse(body);
    if (!form.success) {
      send(
        res,
        400,
        verifyEmailRequestPage({ error: 'Enter your login.', returnTo }),
      );
      return;
    }
    const login = form.data.login;
    if (!(await this.allowed(req, res, login))) {
      send(
        res,
        429,
        verifyEmailRequestPage({ error: TOO_MANY, login, returnTo }),
      );
      return;
    }
    const outcome = await this.emails.requestVerificationByLogin(login);
    this.logger.log(`Address verification requested: ${outcome}`);
    send(res, 200, emailRequestedPage('verify', returnTo));
  }

  @Get('verify-email/confirm')
  async confirmPage(@Query('token') token: unknown, @Res() res: Response) {
    if (!(await this.emails.isUsable(token, 'verify_email'))) {
      send(res, 410, linkDidNotWork('/account/verify-email'));
      return;
    }
    send(res, 200, verifyEmailConfirmPage(token as string));
  }

  @Post('verify-email/confirm')
  async confirm(@Body() body: Form, @Res() res: Response): Promise<void> {
    try {
      await this.emails.confirmVerification(body.token);
      send(
        res,
        200,
        accountMessagePage(
          'Your email address is verified',
          'Invitations to organizations sent to it are granted now. You can close this window.',
        ),
      );
    } catch (error) {
      if (!(error instanceof EmailLinkInvalidError)) throw error;
      send(res, 410, linkDidNotWork('/account/verify-email'));
    }
  }

  /** Counts the request; past a limit, `Retry-After` is set and false returned. */
  private async allowed(
    req: Request,
    res: Response,
    login: string,
  ): Promise<boolean> {
    const result = await this.limits.accountEmailRequest(
      clientAddress(req),
      login,
    );
    if (!result.allowed) {
      res.set('Retry-After', String(result.retryAfterSeconds));
    }
    return result.allowed;
  }
}

const TOO_MANY = 'Too many requests for emails. Try again later.';

function linkDidNotWork(askAgain: string): string {
  return accountMessagePage("This link doesn't work", LINK_DID_NOT_WORK, {
    href: askAgain,
    label: 'Ask for a new link',
  });
}

function send(res: Response, status: number, html: string): void {
  res
    .status(status)
    .set('Cache-Control', 'no-store')
    // Links carry their token in the query: never pass it on.
    .set('Referrer-Policy', 'no-referrer')
    .type('html')
    .send(html);
}

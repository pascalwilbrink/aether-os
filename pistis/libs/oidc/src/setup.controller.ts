import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import {
  DomainError,
  Public,
  ValidationProblemException,
  zCreateUserRequest,
} from '@pistis/core';
import {
  AccountsService,
  InvalidCredentialsError,
  RootAccountService,
  UsersService,
} from '@pistis/users';

import { clientAddress } from './interactions.controller.js';
import {
  setupClosedPage,
  setupPage,
  setupSignInPage,
  type SetupPageOptions,
} from './pages.js';
import { RateLimits } from './rate-limits.js';
import { type SetupSession, SetupSessions } from './setup-sessions.js';

/** The root account's failures count under their own key, apart from users' logins. */
const rateKey = (login: string) => `root:${login}`;

const zSetupSignIn = z.object({
  login: z.string().min(1).max(320),
  password: z.string().min(1).max(256),
});

/** The form's fields; an empty email address is none. */
const zSetupUser = z.object({
  displayName: z.string().trim(),
  email: z
    .string()
    .trim()
    .transform((value) => value || null),
  login: z.string().trim(),
  password: z.string(),
});

type Form = Record<string, unknown>;

/**
 * The root account's pages (CLAUDE.md, Root account), outside `/v1` like
 * the sign-in pages: sign in with the root account, create your own
 * account (`AccountsService.createUser`, with a password), and disable the
 * root account. Plain HTML forms; the root account never gets a token.
 */
@Controller('setup')
@Public()
export class SetupController {
  constructor(
    private readonly root: RootAccountService,
    private readonly accounts: AccountsService,
    private readonly users: UsersService,
    private readonly sessions: SetupSessions,
    private readonly limits: RateLimits,
  ) {}

  @Get()
  async show(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await this.session(req, res);
    if (session === 'closed') return;
    if (!session) {
      this.send(res, 200, setupSignInPage());
      return;
    }
    await this.dashboard(res, 200, session, {});
  }

  @Post('login')
  async login(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (!(await this.open(res))) return;
    const form = zSetupSignIn.safeParse(body);
    if (!form.success) {
      this.send(
        res,
        400,
        setupSignInPage({ error: 'Enter the login and password.' }),
      );
      return;
    }
    const { login, password } = form.data;
    const address = clientAddress(req);
    const allowed = await this.limits.signInAllowed(address, rateKey(login));
    if (!allowed.allowed) {
      res.set('Retry-After', String(allowed.retryAfterSeconds));
      this.send(
        res,
        429,
        setupSignInPage({
          error: 'Too many failed sign-in attempts. Try again later.',
        }),
      );
      return;
    }
    try {
      const state = await this.root.signIn(login, password);
      await this.limits.signInSucceeded(rateKey(login));
      this.sessions.start(res, state.configuredAt);
      res.redirect(303, '/setup');
    } catch (error) {
      if (!(error instanceof InvalidCredentialsError)) throw error;
      await this.limits.signInFailed(address, rateKey(login));
      this.send(
        res,
        401,
        setupSignInPage({ error: 'The login or password is wrong.' }),
      );
    }
  }

  @Post('users')
  async createUser(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = await this.formSession(req, res, body);
    if (!session) return;
    const form = zSetupUser.safeParse(body);
    const values: SetupPageOptions['values'] = form.success
      ? {
          displayName: form.data.displayName,
          email: form.data.email ?? undefined,
          login: form.data.login,
        }
      : {};
    const request = form.success
      ? zCreateUserRequest.safeParse({
          displayName: form.data.displayName,
          email: form.data.email,
          password: { login: form.data.login, password: form.data.password },
        })
      : null;
    if (!request?.success) {
      const problems = (request?.error.issues ?? []).map(
        (issue) => `${fieldName(issue.path)}: ${issue.message}`,
      );
      await this.dashboard(res, 400, session, {
        error: `Check the form. ${problems.join('; ')}`.trim(),
        values,
      });
      return;
    }
    try {
      const user = await this.accounts.createUser(request.data);
      await this.dashboard(res, 201, session, {
        notice: `Created ${user.displayName}'s account: they sign in with ${form.success ? form.data.login.toLowerCase() : ''}.`,
      });
    } catch (error) {
      if (
        !(error instanceof DomainError) &&
        !(error instanceof ValidationProblemException)
      ) {
        throw error;
      }
      await this.dashboard(res, 409, session, {
        error: error.message,
        values,
      });
    }
  }

  @Post('disable')
  async disable(
    @Body() body: Form,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const session = await this.formSession(req, res, body);
    if (!session) return;
    try {
      await this.root.disable();
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      await this.dashboard(res, 409, session, { error: error.message });
      return;
    }
    this.sessions.end(res);
    this.send(
      res,
      200,
      setupClosedPage(
        'The root account is disabled. Sign in with your own account and create your organization.',
      ),
    );
  }

  @Post('logout')
  logout(@Res() res: Response): void {
    this.sessions.end(res);
    res.redirect(303, '/setup');
  }

  /** Whether there's an enabled root account; answers 404 otherwise. */
  private async open(res: Response): Promise<boolean> {
    const state = await this.root.state();
    if (state?.enabled) return true;
    this.sessions.end(res);
    this.send(
      res,
      404,
      setupClosedPage(
        'There is no root account to sign in with. Sign in with your own account.',
      ),
    );
    return false;
  }

  /**
   * The signed-in session, null for none, or `closed` once the 404 page was
   * sent. A session ends when the root account is disabled or the
   * deployment set a new password.
   */
  private async session(
    req: Request,
    res: Response,
  ): Promise<SetupSession | null | 'closed'> {
    const state = await this.root.state();
    if (!state?.enabled) {
      await this.open(res);
      return 'closed';
    }
    const session = this.sessions.read(req);
    return session && session.configuredAt === state.configuredAt.getTime()
      ? session
      : null;
  }

  /** A form's session: signed in, with the session's `csrf`; else answered. */
  private async formSession(
    req: Request,
    res: Response,
    body: Form,
  ): Promise<SetupSession | null> {
    const session = await this.session(req, res);
    if (session === 'closed') return null;
    if (!session) {
      this.send(res, 401, setupSignInPage({ error: 'Sign in again.' }));
      return null;
    }
    if (!this.sessions.checkCsrf(session, body.csrf)) {
      this.send(res, 403, setupSignInPage({ error: 'Sign in again.' }));
      return null;
    }
    return session;
  }

  private async dashboard(
    res: Response,
    status: number,
    session: SetupSession,
    options: Omit<SetupPageOptions, 'csrf' | 'hasUsers'>,
  ): Promise<void> {
    this.send(
      res,
      status,
      setupPage({
        ...options,
        csrf: this.sessions.csrf(session),
        hasUsers: await this.users.hasActiveUser(),
      }),
    );
  }

  private send(res: Response, status: number, html: string): void {
    res.status(status).set('Cache-Control', 'no-store').type('html').send(html);
  }
}

function fieldName(path: PropertyKey[]): string {
  const last = String(path[path.length - 1] ?? 'form');
  return (
    {
      displayName: 'Your name',
      email: 'Email address',
      login: 'Login',
      password: 'Password',
    }[last] ?? last
  );
}

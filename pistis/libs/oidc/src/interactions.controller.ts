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
import type { InteractionResults } from 'oidc-provider';

import {
  AccountsService,
  InvalidCredentialsError,
  UserDisabledError,
} from '@pistis/users';

import { Public } from '@pistis/core';

import { SignInForm } from './dto/sign-in.form.js';
import { InteractionErrorFilter } from './interaction-error.filter.js';
import { OidcProviderService } from './oidc-provider.service.js';
import {
  errorPage,
  factorAddedPage,
  mfaSetupPage,
  secondFactorPage,
  signInPage,
} from './pages.js';
import { issuesUserTokens, PolisDirectory } from './polis-directory.js';
import { RateLimits } from './rate-limits.js';
import {
  amrOf,
  SecondFactorSignIn,
  type FirstFactor,
  type PendingSecondFactor,
} from './second-factor-sign-in.js';
import { organizationOf, requestedResources } from './resources.js';
import {
  SIGN_IN_SUBMISSION,
  SignInAudit,
  type SignInSubmission,
} from './sign-in-audit.js';
import {
  UpstreamSignInError,
  UpstreamSignInService,
} from './upstream/upstream-sign-in.service.js';

const OIDC_SCOPES = ['openid', 'offline_access', 'profile', 'email'];

/**
 * Sign-in and consent for oidc-provider's interactions, outside `/v1`
 * (docs/api.md: OIDC endpoints are fixed by the standard).
 *
 * - `login`: the sign-in page: a login and password (`AccountsService`), or
 *   an external OpenID Connect provider (`UpstreamSignInService`), which
 *   comes back to `callback/:provider` and finishes on the interaction's
 *   own URL.
 * - `consent`: no page. Pistis grants the requested scopes, and an
 *   organization resource only to a member of an active organization;
 *   anything else ends the request with `access_denied`.
 *
 * Signing in to an organization, and failing to as one of its members, is
 * recorded for its audit log (`SignInAudit`).
 */
@Controller('interaction')
@UseFilters(InteractionErrorFilter)
// The sign-in pages: no token yet, by definition.
@Public()
export class InteractionsController {
  constructor(
    private readonly oidc: OidcProviderService,
    private readonly accounts: AccountsService,
    private readonly directory: PolisDirectory,
    private readonly upstream: UpstreamSignInService,
    private readonly limits: RateLimits,
    private readonly audit: SignInAudit,
    private readonly secondFactor: SecondFactorSignIn,
  ) {}

  @Get(':uid')
  async show(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const details = await this.oidc.provider.interactionDetails(req, res);
    if (details.prompt.name === 'login') {
      const pending = await this.secondFactor.find(uid);
      res.type('html').send(
        pending
          ? await this.pendingPage(uid, pending)
          : this.signInPage(uid, {
              // A session without the second factor asked for now.
              notice: details.prompt.reasons.includes('mfa_required')
                ? 'Sign in again: this needs two-step sign-in.'
                : undefined,
            }),
      );
      return;
    }
    await this.consent(req, res);
  }

  @Post(':uid/login')
  async login(
    @Param('uid') uid: string,
    @Body() form: SignInForm,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const details = await this.oidc.provider.interactionDetails(req, res);
    const address = clientAddress(req);
    const allowed = await this.limits.signInAllowed(address, form.login);
    if (!allowed.allowed) {
      res
        .status(429)
        .set('Retry-After', String(allowed.retryAfterSeconds))
        .type('html')
        .send(
          this.signInPage(uid, {
            error: `Too many failed sign-in attempts. Try again in ${waitText(allowed.retryAfterSeconds)}.`,
            login: form.login,
          }),
        );
      return;
    }
    try {
      const user = await this.accounts.signInWithPassword(
        form.login,
        form.password,
      );
      await this.limits.signInSucceeded(form.login);
      if (
        await this.continueSignIn(
          uid,
          user.id,
          details.params.resource,
          {
            method: 'password',
            provider: null,
          },
          res,
          form.login,
        )
      ) {
        return;
      }
      await this.oidc.provider.interactionFinished(
        req,
        res,
        signedIn(user.id, { method: 'password', provider: null }),
        {
          mergeWithLastSubmission: false,
        },
      );
    } catch (error) {
      if (
        error instanceof InvalidCredentialsError ||
        error instanceof UserDisabledError
      ) {
        if (error instanceof InvalidCredentialsError) {
          await this.limits.signInFailed(address, form.login);
        }
        this.audit.failedInBackground({
          ...(error instanceof UserDisabledError
            ? { userId: error.userId, reason: 'user_disabled' as const }
            : { login: form.login, reason: 'invalid_credentials' as const }),
          method: 'password',
          provider: null,
          clientId: String(details.params.client_id),
          resource: details.params.resource,
        });
        res
          .status(401)
          .type('html')
          .send(
            this.signInPage(uid, {
              error:
                error instanceof UserDisabledError
                  ? 'This account is disabled.'
                  : 'The login or password is wrong.',
              login: form.login,
            }),
          );
        return;
      }
      throw error;
    }
  }

  /**
   * The second factor, after the password (`docs/mfa.md`, Signing in): a
   * code from an authenticator app or a recovery code, or a passkey's
   * answer (`credential`, with its `challengeId`). Wrong ones count
   * per user and per address; past the user's limit the pending sign-in
   * ends and the person starts again with their password.
   */
  @Post(':uid/second-factor')
  async secondFactorStep(
    @Param('uid') uid: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const details = await this.oidc.provider.interactionDetails(req, res);
    const pending = await this.secondFactor.find(uid);
    if (!pending) {
      res
        .status(400)
        .type('html')
        .send(
          this.signInPage(uid, {
            error: 'This sign-in has expired. Enter your password again.',
          }),
        );
      return;
    }
    if (pending.setup) {
      res.redirect(303, `/interaction/${encodeURIComponent(uid)}`);
      return;
    }
    const userId = pending.accountId;
    const allowed = await this.limits.secondFactorAllowed(userId);
    if (!allowed.allowed) {
      await this.secondFactor.end(uid);
      res
        .status(429)
        .set('Retry-After', String(allowed.retryAfterSeconds))
        .type('html')
        .send(
          this.signInPage(uid, {
            error: `Too many wrong codes. Try again in ${waitText(allowed.retryAfterSeconds)}.`,
          }),
        );
      return;
    }
    // A passkey's answer (`credential`, `challengeId`), or a code.
    const passkey = typeof body.credential === 'string' && body.credential;
    const code = typeof body.code === 'string' ? body.code.slice(0, 64) : '';
    const result = passkey
      ? await this.secondFactor.verifyPasskey(
          userId,
          body.credential,
          body.challengeId,
        )
      : code
        ? await this.secondFactor.verify(userId, code)
        : null;
    if (!result) {
      const more = await this.limits.secondFactorFailed(
        clientAddress(req),
        userId,
      );
      this.audit.failedInBackground({
        userId,
        reason: 'invalid_second_factor',
        ...pending.first,
        clientId: String(details.params.client_id),
        resource: details.params.resource,
      });
      if (!more) {
        await this.secondFactor.end(uid);
        res
          .status(429)
          .type('html')
          .send(
            this.signInPage(uid, {
              error: 'Too many wrong codes. Try again later.',
            }),
          );
        return;
      }
      res
        .status(401)
        .type('html')
        .send(
          await this.secondFactorPage(uid, userId, {
            error: passkey
              ? "That passkey didn't work. Try again, or use a code."
              : "That code didn't work. Try the newest one from your app.",
          }),
        );
      return;
    }
    await this.limits.secondFactorSucceeded(userId);
    await this.secondFactor.end(uid);
    await this.oidc.provider.interactionFinished(
      req,
      res,
      signedIn(userId, pending.first, amrOf(result, pending.first)),
      { mergeWithLastSubmission: false },
    );
  }

  /**
   * After a first factor: on to the second factor or to setting one up when
   * the sign-in needs it (`SecondFactorSignIn.nextStep`), answering the
   * page; false when the sign-in can finish now.
   */
  private async continueSignIn(
    uid: string,
    userId: string,
    resource: unknown,
    first: FirstFactor,
    res: Response,
    login?: string,
  ): Promise<boolean> {
    const step = await this.secondFactor.nextStep(userId, resource, first);
    if (!step) return false;
    if (step === 'second-factor') {
      // Unless its guesses ran out.
      const codes = await this.limits.secondFactorAllowed(userId);
      if (!codes.allowed) {
        res
          .status(429)
          .set('Retry-After', String(codes.retryAfterSeconds))
          .type('html')
          .send(
            this.signInPage(uid, {
              error: `Too many wrong codes. Try again in ${waitText(codes.retryAfterSeconds)}.`,
              login,
            }),
          );
        return true;
      }
    }
    await this.secondFactor.begin(uid, userId, {
      first,
      setup: step === 'setup',
    });
    const pending = await this.secondFactor.find(uid);
    res
      .status(200)
      .type('html')
      .send(
        pending
          ? await this.pendingPage(uid, pending)
          : this.signInPage(uid, { error: 'Please sign in again.' }),
      );
    return true;
  }

  /** The page of a pending sign-in: the second factor, or setting one up. */
  private async pendingPage(
    uid: string,
    pending: PendingSecondFactor,
  ): Promise<string> {
    if (!pending.setup) {
      return this.secondFactorPage(uid, pending.accountId);
    }
    if (pending.added) {
      return factorAddedPage(uid);
    }
    return mfaSetupPage(uid, {
      passkey: await this.secondFactor.setupPrompt(pending.accountId),
    });
  }

  /** The second-factor page, offering the user's passkeys (a new challenge) when they have any. */
  private async secondFactorPage(
    uid: string,
    userId: string,
    options: { error?: string } = {},
  ): Promise<string> {
    return secondFactorPage(uid, {
      ...options,
      passkey: await this.secondFactor.passkeyPrompt(userId),
    });
  }

  /** Leaves the second-factor page for the password form (someone else). */
  @Get(':uid/restart')
  async restart(
    @Param('uid') uid: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.oidc.provider.interactionDetails(req, res);
    await this.secondFactor.end(uid);
    res.redirect(303, `/interaction/${encodeURIComponent(uid)}`);
  }

  /** The fixed redirect URI for every sign-in with `provider`. */
  @Get('callback/:provider')
  async upstreamCallback(
    @Param('provider') provider: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const query = new URL(req.originalUrl, 'http://pistis').searchParams;
    const uid = await this.upstream.interactionOf(
      provider,
      query.get('state') ?? undefined,
    );
    if (!uid) {
      res
        .status(400)
        .type('html')
        .send(errorPage('This sign-in has expired. Please start again.'));
      return;
    }
    // On to the interaction's own URL, where its cookie is sent.
    res.redirect(
      303,
      `/interaction/${encodeURIComponent(uid)}/upstream/${encodeURIComponent(provider)}/callback?${query}`,
    );
  }

  @Get(':uid/upstream/:provider')
  async startUpstream(
    @Param('uid') uid: string,
    @Param('provider') provider: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.oidc.provider.interactionDetails(req, res);
    try {
      res.redirect(303, (await this.upstream.start(uid, provider)).href);
    } catch (error) {
      this.signInFailed(uid, error, res);
    }
  }

  @Get(':uid/upstream/:provider/callback')
  async finishUpstream(
    @Param('uid') uid: string,
    @Param('provider') provider: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    // Throws unless this browser holds interaction `uid`.
    const details = await this.oidc.provider.interactionDetails(req, res);
    try {
      const upstream = await this.upstream.complete(
        uid,
        provider,
        new URL(req.originalUrl, 'http://pistis').searchParams,
      );
      const { user } = await this.accounts.resolveSignIn(upstream.identity);
      const first: FirstFactor = {
        method: 'external',
        provider,
        amr: upstream.amr,
        askPistis: upstream.secondFactor === 'pistis',
      };
      if (
        await this.continueSignIn(
          uid,
          user.id,
          details.params.resource,
          first,
          res,
        )
      ) {
        return;
      }
      await this.oidc.provider.interactionFinished(
        req,
        res,
        signedIn(user.id, { method: 'external', provider }, upstream.amr),
        { mergeWithLastSubmission: false },
      );
    } catch (error) {
      if (error instanceof UserDisabledError) {
        this.audit.failedInBackground({
          userId: error.userId,
          reason: 'user_disabled',
          method: 'external',
          provider,
          clientId: String(details.params.client_id),
          resource: details.params.resource,
        });
      }
      this.signInFailed(uid, error, res);
    }
  }

  private signInPage(
    uid: string,
    options: { error?: string; login?: string; notice?: string } = {},
  ): string {
    return signInPage(uid, { ...options, providers: this.upstream.list() });
  }

  /** Back to the sign-in page with what went wrong; anything unexpected rethrows. */
  private signInFailed(uid: string, error: unknown, res: Response): void {
    if (error instanceof UpstreamSignInError) {
      res
        .status(400)
        .type('html')
        .send(this.signInPage(uid, { error: error.message }));
      return;
    }
    if (error instanceof UserDisabledError) {
      res
        .status(401)
        .type('html')
        .send(this.signInPage(uid, { error: 'This account is disabled.' }));
      return;
    }
    throw error;
  }

  private async consent(req: Request, res: Response): Promise<void> {
    const provider = this.oidc.provider;
    const details = await provider.interactionDetails(req, res);
    const accountId = details.session?.accountId;
    const clientId = String(details.params.client_id);
    if (!accountId) {
      await this.deny(req, res, 'not signed in');
      return;
    }

    const resources = requestedResources(details.params.resource);
    for (const resource of resources) {
      const organizationId = organizationOf(resource);
      if (organizationId === undefined) {
        await this.deny(req, res, `unknown resource ${resource}`);
        return;
      }
      if (organizationId) {
        const [roles, status] = await Promise.all([
          this.directory.membershipRoles(accountId, organizationId),
          this.directory.organizationStatus(organizationId),
        ]);
        if (!roles) {
          await this.deny(req, res, 'not a member of the organization');
          return;
        }
        if (!issuesUserTokens(status, roles)) {
          await this.deny(req, res, 'the organization is suspended');
          return;
        }
      }
    }

    const grant = details.grantId
      ? ((await provider.Grant.find(details.grantId)) ??
        new provider.Grant({ accountId, clientId }))
      : new provider.Grant({ accountId, clientId });
    const scope = details.params.scope;
    const requested = typeof scope === 'string' ? scope.split(' ') : [];
    grant.addOIDCScope(
      requested.filter((scope) => OIDC_SCOPES.includes(scope)).join(' '),
    );
    for (const resource of resources) {
      grant.addResourceScope(resource, 'api');
    }
    const grantId = await grant.save();
    await this.audit.succeeded({
      userId: accountId,
      clientId,
      resources,
      submission: submissionOf(details.lastSubmission),
    });

    const result: InteractionResults = { consent: { grantId } };
    await provider.interactionFinished(req, res, result, {
      mergeWithLastSubmission: true,
    });
  }

  private deny(req: Request, res: Response, reason: string): Promise<void> {
    return this.oidc.provider.interactionFinished(
      req,
      res,
      { error: 'access_denied', error_description: reason },
      { mergeWithLastSubmission: false },
    );
  }
}

/** A login's result, with how the person signed in (for consent's record). */
export function signedIn(
  accountId: string,
  submission: SignInSubmission,
  amr?: string[],
): InteractionResults {
  return {
    // amr and acr on the session, and from it on tokens (docs/mfa.md): a
    // password alone is `pwd`, an external provider `fed` (plus `mfa` when
    // its own second factor counts); acr only with a second factor.
    login: {
      accountId,
      amr: amr ?? (submission.method === 'password' ? ['pwd'] : ['fed']),
      ...(amr?.includes('mfa') ? { acr: 'urn:aether-os:mfa' } : {}),
    },
    [SIGN_IN_SUBMISSION]: {
      method: submission.method,
      provider: submission.provider,
    },
  };
}

/** How the person signed in this time; undefined when no credentials were asked. */
function submissionOf(
  lastSubmission: InteractionResults | undefined,
): SignInSubmission | undefined {
  const value = lastSubmission?.[SIGN_IN_SUBMISSION] as
    Partial<SignInSubmission> | undefined;
  if (
    value?.method !== 'password' &&
    value?.method !== 'external' &&
    value?.method !== 'passkey'
  ) {
    return undefined;
  }
  return {
    method: value.method,
    provider: typeof value.provider === 'string' ? value.provider : null,
  };
}

/** The client's address, through the proxies Pistis trusts (`TRUST_PROXY`). */
export function clientAddress(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function waitText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? 'a minute' : `${minutes} minutes`;
}

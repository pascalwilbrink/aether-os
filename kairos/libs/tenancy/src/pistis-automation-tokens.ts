import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { decodeJwt } from 'jose';

import { ServiceTokens } from '@kairos/core';

import {
  AutomationAccessDeniedError,
  AutomationTokens,
  type AutomationIdentity,
} from './automation-tokens.js';

export const AUTOMATION_TOKENS_OPTIONS = Symbol('AUTOMATION_TOKENS_OPTIONS');

export interface AutomationTokensOptions {
  /** Pistis's issuer; the token endpoint is discovered from it. */
  issuer: string;
  /** Kairos's own client (`token_exchange: ['automation-token']`). */
  clientId: string;
  clientSecret: string;
  timeoutMs?: number;
}

/** Pistis's answers that mean "not this service account", not "try again". */
const REFUSALS = new Set(['invalid_grant', 'invalid_target']);
/** Pistis issues them for 5 minutes; one is renewed in its last minute. */
const REFRESH_BEFORE_EXPIRY_MS = 60_000;
/** Sources kept at once; the oldest go first. */
const MAX_SOURCES = 1000;

/**
 * Automation tokens from Pistis's token exchange (`pistis/CLAUDE.md`, Token
 * exchange): Kairos authenticates as its own client and asks for the
 * automation's service account, `automation_id` and `project_id`.
 */
@Injectable()
export class PistisAutomationTokens extends AutomationTokens {
  private readonly logger = new Logger(PistisAutomationTokens.name);
  private readonly sources = new Map<string, AutomationTokenSource>();
  private tokenEndpoint: string | undefined;

  constructor(
    @Inject(AUTOMATION_TOKENS_OPTIONS)
    private readonly options: AutomationTokensOptions,
  ) {
    super();
  }

  for(automation: AutomationIdentity): ServiceTokens {
    const key = [
      automation.serviceAccountId,
      automation.projectId,
      automation.automationId,
    ].join(':');
    let source = this.sources.get(key);
    if (!source) {
      if (this.sources.size >= MAX_SOURCES) {
        const oldest = this.sources.keys().next().value;
        if (oldest !== undefined) this.sources.delete(oldest);
      }
      source = new AutomationTokenSource(() => this.exchange(automation));
      this.sources.set(key, source);
    }
    return source;
  }

  private async exchange(
    automation: AutomationIdentity,
  ): Promise<{ token: string; expiresAt: number }> {
    let response: Response;
    try {
      response = await fetch(await this.endpoint(), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from(
            `${encodeURIComponent(this.options.clientId)}:${encodeURIComponent(this.options.clientSecret)}`,
          ).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token: automation.serviceAccountId,
          subject_token_type: 'urn:aether-os:token-type:service-account',
          project_id: automation.projectId,
          automation_id: automation.automationId,
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
      });
    } catch (error) {
      throw this.unavailable(String(error));
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        error_description?: string;
      };
      const detail = `${body.error ?? response.status}${body.error_description ? `: ${body.error_description}` : ''}`;
      if (body.error && REFUSALS.has(body.error)) {
        throw new AutomationAccessDeniedError(
          `Pistis refused a token for service account ${automation.serviceAccountId} (${detail}).`,
        );
      }
      // Kairos's own client misconfigured, or Pistis failing: retried later.
      throw this.unavailable(`HTTP ${response.status} (${detail})`);
    }
    const { access_token: token, expires_in: expiresIn } =
      (await response.json()) as { access_token: string; expires_in: number };
    // Pistis knows only the account's own organization.
    if (decodeJwt(token).org_id !== automation.organizationId) {
      throw new AutomationAccessDeniedError(
        `Service account ${automation.serviceAccountId} doesn't belong to organization ${automation.organizationId}.`,
      );
    }
    return { token, expiresAt: Date.now() + expiresIn * 1000 };
  }

  private async endpoint(): Promise<string> {
    if (!this.tokenEndpoint) {
      const discovery = `${this.options.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`;
      const response = await fetch(discovery, {
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
      });
      if (!response.ok) {
        throw new Error(`${discovery} answered ${response.status}`);
      }
      this.tokenEndpoint = (
        (await response.json()) as { token_endpoint: string }
      ).token_endpoint;
    }
    return this.tokenEndpoint;
  }

  private unavailable(reason: string): ServiceUnavailableException {
    this.logger.warn(`No automation token from Pistis: ${reason}`);
    return new ServiceUnavailableException(
      `Pistis can't give an automation token right now (${reason}).`,
    );
  }
}

/** One automation's tokens, cached; concurrent callers share one request. */
class AutomationTokenSource extends ServiceTokens {
  private cached: { token: string; expiresAt: number } | undefined;
  private pending: Promise<string> | undefined;

  constructor(
    private readonly fetchToken: () => Promise<{
      token: string;
      expiresAt: number;
    }>,
  ) {
    super();
  }

  override invalidate(): void {
    this.cached = undefined;
  }

  token(): Promise<string> {
    if (
      this.cached &&
      this.cached.expiresAt - REFRESH_BEFORE_EXPIRY_MS > Date.now()
    ) {
      return Promise.resolve(this.cached.token);
    }
    this.pending ??= this.fetchToken()
      .then((fetched) => {
        this.cached = fetched;
        return fetched.token;
      })
      .finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }
}

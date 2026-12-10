import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  createPistisHttpClient,
  createPolisHttpClient,
  fetchFailure,
  PistisApi,
  PolisApi,
  ProblemException,
} from '@kairos/core';

import {
  AutomationAccounts,
  type NewAutomationAccount,
} from './automation-accounts.js';

export const AUTOMATION_ACCOUNTS_OPTIONS = Symbol(
  'AUTOMATION_ACCOUNTS_OPTIONS',
);

export interface AutomationAccountsOptions {
  pistisUrl: string;
  polisUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

/** What the generated clients return for a request. */
interface Answer<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * `AutomationAccounts` over Pistis's and Polis's APIs (the generated
 * clients), the caller's token on every request. Never retried: these
 * calls create things. When a membership can't be granted, the account
 * just made is disabled again (best effort, logged when that fails too).
 */
@Injectable()
export class HttpAutomationAccounts extends AutomationAccounts {
  private readonly logger = new Logger(HttpAutomationAccounts.name);
  private readonly pistis: ReturnType<typeof createPistisHttpClient>;
  private readonly polis: ReturnType<typeof createPolisHttpClient>;

  constructor(
    @Inject(AUTOMATION_ACCOUNTS_OPTIONS) options: AutomationAccountsOptions,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    const timed: typeof fetch = (input, init) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    this.pistis = createPistisHttpClient({
      baseUrl: options.pistisUrl,
      fetch: timed,
    });
    this.polis = createPolisHttpClient({
      baseUrl: options.polisUrl,
      fetch: timed,
    });
  }

  async create(
    callerToken: string,
    { organizationId, projectId, owner, name }: NewAutomationAccount,
  ): Promise<string> {
    const headers = bearer(callerToken);
    const account = await this.call('Pistis', () =>
      PistisApi.createServiceAccount({
        client: this.pistis,
        headers,
        path: { organizationId },
        body: {
          name: `${owner.kind === 'workflow' ? 'Workflow' : 'Automation'}: ${name}`.slice(
            0,
            200,
          ),
          description: `The tasks of Kairos ${owner.kind} ${owner.id} (project ${projectId}) run as this account. Kairos disables it when the ${owner.kind} is archived.`,
        },
      }),
    );
    try {
      const subject = {
        subjectType: 'service_account' as const,
        subject: account.id,
      };
      await this.call('Polis', () =>
        PolisApi.createMembership({
          client: this.polis,
          headers,
          path: { organizationId },
          body: { ...subject, roles: ['member'] },
        }),
      );
      await this.call('Polis', () =>
        PolisApi.createProjectMembership({
          client: this.polis,
          headers,
          path: { organizationId, projectId },
          body: { ...subject, role: 'editor' },
        }),
      );
    } catch (error) {
      await this.disable(callerToken, organizationId, account.id).catch(
        (failure: unknown) =>
          this.logger.warn(
            `Service account ${account.id} couldn't be disabled after a failed setup: ${failure instanceof Error ? failure.message : String(failure)}`,
          ),
      );
      throw error;
    }
    return account.id;
  }

  async disable(
    callerToken: string,
    organizationId: string,
    serviceAccountId: string,
  ): Promise<void> {
    await this.call('Pistis', () =>
      PistisApi.disableServiceAccount({
        client: this.pistis,
        headers: bearer(callerToken),
        path: { organizationId, serviceAccountId },
      }),
    );
  }

  /**
   * The body of a 2xx. A refusal comes back with its status and `code` (a
   * refused token as `403`: Kairos accepted it, so the owner refused it);
   * a 5xx, a timeout or no answer is a `503`.
   */
  private async call<T>(
    service: 'Pistis' | 'Polis',
    request: () => Promise<Answer<T>>,
  ): Promise<T> {
    let answer: Answer<T>;
    try {
      answer = await request();
    } catch (error) {
      throw this.unavailable(service, fetchFailure(error));
    }
    const { data, error, response } = answer;
    if (!response) {
      throw this.unavailable(service, fetchFailure(error));
    }
    if (response.ok && data !== undefined) {
      return data;
    }
    if (response.ok || response.status >= 500) {
      throw this.unavailable(service, `HTTP ${response.status}`);
    }
    const problem = (error ?? {}) as { code?: unknown; detail?: unknown };
    const status = response.status === 401 ? 403 : response.status;
    const code =
      typeof problem.code === 'string'
        ? problem.code
        : status === 403
          ? 'FORBIDDEN'
          : `HTTP_${status}`;
    const detail =
      typeof problem.detail === 'string'
        ? problem.detail
        : `It answered ${response.status}.`;
    throw new ProblemException(status, code, `${service}: ${detail}`, {
      upstream: service.toLowerCase(),
    });
  }

  private unavailable(
    service: string,
    reason: string,
  ): ServiceUnavailableException {
    this.logger.warn(`${service} didn't answer: ${reason}`);
    return new ServiceUnavailableException(
      `${service} can't be reached right now (${reason}). Try again.`,
    );
  }
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

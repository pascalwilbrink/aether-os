import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  createErgonHttpClient,
  ErgonApi,
  fetchFailure,
  type ServiceTokens,
} from '@kairos/core';

import { AutomationAccessDeniedError } from '@kairos/tenancy';

import { ErgonClient, type WorkItem } from './ergon-client.js';
import { ErgonUnavailableError } from './automation.errors.js';

export const ERGON_CLIENT_OPTIONS = Symbol('ERGON_CLIENT_OPTIONS');

export interface ErgonClientOptions {
  baseUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

/**
 * `ErgonClient` over Ergon's HTTP API, with the client generated from its
 * spec and the automation's token. Every call has a timeout; it's retried
 * once on a network error, and once with a fresh token on a 401 or a
 * `403 ACCESS_CHANGED` (a token older than a change to the account's
 * access); any other 403 is the account's refusal.
 */
@Injectable()
export class HttpErgonClient extends ErgonClient {
  private readonly logger = new Logger(HttpErgonClient.name);
  private readonly client: ReturnType<typeof createErgonHttpClient>;

  constructor(@Inject(ERGON_CLIENT_OPTIONS) options: ErgonClientOptions) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createErgonHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
    });
  }

  async getWorkItem(
    organizationId: string,
    workItemId: string,
    tokens: ServiceTokens,
  ): Promise<WorkItem | null> {
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      try {
        const token = await tokens.token();
        const { data, error, response } = await ErgonApi.getWorkItem({
          client: this.client,
          path: { organizationId, workItemId },
          auth: () => token,
        });
        if (!response) {
          // A failed fetch comes back as `error`: retried below.
          throw new NoAnswer(error);
        }
        if (response.status === 404) {
          return null;
        }
        const code = (error as { code?: unknown } | undefined)?.code;
        if (
          (response.status === 401 ||
            (response.status === 403 && code === 'ACCESS_CHANGED')) &&
          !refreshed
        ) {
          refreshed = true;
          attempt--;
          tokens.invalidate();
          continue;
        }
        if (response.status === 401 || response.status === 403) {
          throw new AutomationAccessDeniedError(
            `Ergon refused the automation's service account (${typeof code === 'string' ? code : `HTTP ${response.status}`}).`,
          );
        }
        if (!response.ok || data === undefined) {
          this.logger.warn(`Ergon answered ${response.status}`);
          throw new ErgonUnavailableError(`HTTP ${response.status}`);
        }
        return data;
      } catch (error) {
        // Ergon's own answers, and Pistis's about the automation's token.
        if (
          error instanceof ServiceUnavailableException ||
          error instanceof AutomationAccessDeniedError
        ) {
          throw error;
        }
        if (attempt >= 2) {
          const reason = fetchFailure(
            error instanceof NoAnswer ? error.error : error,
          );
          this.logger.warn(`Ergon didn't answer: ${reason}`);
          throw new ErgonUnavailableError(reason);
        }
      }
    }
  }
}

/** A request that got no response: the generated client's `error`. */
class NoAnswer extends Error {
  constructor(readonly error: unknown) {
    super('No answer');
  }
}

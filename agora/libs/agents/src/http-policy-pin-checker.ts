import { Logger, ServiceUnavailableException } from '@nestjs/common';

import {
  createThemisHttpClient,
  fetchFailure,
  ServiceTokens,
  ThemisApi,
} from '@agora/core';

import { AgentVersionChoiceError } from './agent.errors.js';

export interface ThemisClientOptions {
  baseUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

const NOT_PINNABLE = 'POLICY_SET_VERSION_NOT_PINNABLE';

/**
 * Whether a version may pin a policy set version: Themis's
 * `checkPolicyPin`, with Agora's own token (`platform:read`;
 * ../themis/CLAUDE.md). Its 409 becomes the same error here; anything else
 * Themis answers, or not answering, is `503`. The check changes nothing, so
 * a network error is retried once, and a refused token once with a fresh
 * one.
 */
export class HttpPolicyPinChecker {
  private readonly logger = new Logger(HttpPolicyPinChecker.name);
  private readonly client: ReturnType<typeof createThemisHttpClient>;

  constructor(
    options: ThemisClientOptions,
    private readonly tokens: ServiceTokens,
  ) {
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createThemisHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async assertPinnable(
    organizationId: string,
    policySetVersionId: string,
  ): Promise<void> {
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      let response: Response | undefined;
      let error: unknown;
      try {
        ({ response, error } = await ThemisApi.checkPolicyPin({
          client: this.client,
          path: { organizationId },
          body: { policySetVersionId },
        }));
      } catch (cause) {
        if (attempt < 2) continue;
        throw this.unavailable(fetchFailure(cause));
      }
      if (response?.ok) {
        return;
      }
      if (response?.status === 401 && !refreshed) {
        refreshed = true;
        attempt--;
        this.tokens.invalidate();
        continue;
      }
      const problem = error as { code?: unknown; detail?: unknown } | undefined;
      if (response?.status === 409 && problem?.code === NOT_PINNABLE) {
        throw new AgentVersionChoiceError(
          typeof problem.detail === 'string'
            ? problem.detail
            : `Policy set version ${policySetVersionId} can't be pinned.`,
          NOT_PINNABLE,
        );
      }
      // Generated clients return a failed fetch as an error without a response.
      if (!response && attempt < 2) continue;
      throw this.unavailable(
        response ? `HTTP ${response.status}` : fetchFailure(error),
      );
    }
  }

  private unavailable(reason: string): ServiceUnavailableException {
    this.logger.warn(`Themis couldn't check a version's policy pin: ${reason}`);
    return new ServiceUnavailableException(
      'Themis, which checks a version’s policy pin, is unavailable',
    );
  }
}

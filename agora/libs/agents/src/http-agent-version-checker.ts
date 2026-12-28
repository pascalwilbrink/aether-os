import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  createHephaestusHttpClient,
  fetchFailure,
  HephaestusApi,
  ServiceTokens,
} from '@agora/core';

import {
  AgentVersionChecker,
  type AgentVersionChoices,
} from './agent-version-checker.js';
import { AgentVersionChoiceError } from './agent.errors.js';

export const HEPHAESTUS_CLIENT_OPTIONS = Symbol('HEPHAESTUS_CLIENT_OPTIONS');

export interface HephaestusClientOptions {
  baseUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

/** The codes Hephaestus refuses a version's choices with. */
const CHOICE_CODES = new Set(['TOOL_SERVER_INVALID', 'AGENT_RUNTIME_INVALID']);

/** Checks a version's model: Pylon's catalogue and model policy (`HttpModelChecker`). */
export interface ModelChecker {
  assertAvailable(model: { provider: string; model: string }): Promise<void>;
  assertAllowed(
    organizationId: string,
    choice: {
      model: { provider: string; model: string };
      agentId?: string;
      policySetVersionId?: string | null;
    },
  ): Promise<void>;
}

/** Checks a version's policy pin: Themis (`HttpPolicyPinChecker`). */
export interface PolicyPinChecker {
  assertPinnable(
    organizationId: string,
    policySetVersionId: string,
  ): Promise<void>;
}

/**
 * `AgentVersionChecker`: the model against Pylon's catalogue (`ModelChecker`)
 * first, the policy pin with Themis (`PolicyPinChecker`) when there is one,
 * the model against model policy (Pylon, with the pin), then the tools and
 * the runtime's sandbox with Hephaestus's `checkAgentVersion`,
 * with the client generated from its spec and Agora's own token
 * (`platform:read`).
 * A 409 becomes the same error here; anything else Hephaestus answers, or
 * not answering at all, is `503`. The check changes nothing, so a network
 * error is retried once, and a refused token once with a fresh one.
 */
@Injectable()
export class HttpAgentVersionChecker extends AgentVersionChecker {
  private readonly logger = new Logger(HttpAgentVersionChecker.name);
  private readonly client: ReturnType<typeof createHephaestusHttpClient>;

  constructor(
    @Inject(HEPHAESTUS_CLIENT_OPTIONS) options: HephaestusClientOptions,
    private readonly tokens: ServiceTokens,
    private readonly models: ModelChecker,
    private readonly pins: PolicyPinChecker,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createHephaestusHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async assertChoosable(
    organizationId: string,
    choices: AgentVersionChoices,
  ): Promise<void> {
    if (!choices.routine) {
      await this.models.assertAvailable(choices.model);
    }
    if (choices.policySetVersionId) {
      await this.pins.assertPinnable(
        organizationId,
        choices.policySetVersionId,
      );
    }
    // With the pin checked first: the policy sees the set it names.
    if (!choices.routine) {
      await this.models.assertAllowed(organizationId, choices);
    }
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      let response: Response | undefined;
      let error: unknown;
      try {
        ({ response, error } = await HephaestusApi.checkAgentVersion({
          client: this.client,
          path: { organizationId },
          body: {
            tools: choices.tools,
            ...(choices.runtime ? { runtime: choices.runtime } : {}),
          },
        }));
      } catch (cause) {
        if (attempt < 2) {
          continue;
        }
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
      if (
        response?.status === 409 &&
        typeof problem?.code === 'string' &&
        CHOICE_CODES.has(problem.code)
      ) {
        throw new AgentVersionChoiceError(
          typeof problem.detail === 'string'
            ? problem.detail
            : 'Hephaestus refused the version.',
          problem.code,
        );
      }
      // Generated clients return a failed fetch as an error without a response.
      if (!response && attempt < 2) {
        continue;
      }
      throw this.unavailable(
        response ? `HTTP ${response.status}` : fetchFailure(error),
      );
    }
  }

  private unavailable(reason: string): ServiceUnavailableException {
    this.logger.warn(`Hephaestus couldn't check a version: ${reason}`);
    return new ServiceUnavailableException(
      'Hephaestus, which checks a version’s tools and sandbox, is unavailable',
    );
  }
}

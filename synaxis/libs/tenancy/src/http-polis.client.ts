import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  createPolisHttpClient,
  fetchFailure,
  PolisApi,
  ServiceTokens,
} from '@synaxis/core';

import {
  PolisClient,
  type GroupState,
  type OrganizationState,
  type PersonState,
  type ProjectState,
} from './polis-client.js';
import { PolisUnavailableError } from './tenancy.errors.js';

export const POLIS_CLIENT_OPTIONS = Symbol('POLIS_CLIENT_OPTIONS');

export interface PolisClientOptions {
  baseUrl: string;
  /** Per request; docs/engineering.md's default is 5 seconds. */
  timeoutMs?: number;
}

/**
 * `PolisClient` over Polis's HTTP API, with the client generated from its
 * spec. Every call has a timeout; GETs are retried once on a network error.
 */
@Injectable()
export class HttpPolisClient extends PolisClient {
  private readonly logger = new Logger(HttpPolisClient.name);
  private readonly client: ReturnType<typeof createPolisHttpClient>;

  constructor(
    @Inject(POLIS_CLIENT_OPTIONS) options: PolisClientOptions,
    private readonly tokens: ServiceTokens,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 5000;
    this.client = createPolisHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      // Synaxis's own token from Pistis (client credentials,
      // platform:read): these are platform-level reads.
      auth: () => tokens.token(),
    });
  }

  async getOrganization(
    organizationId: string,
  ): Promise<OrganizationState | null> {
    const result = await this.call(() =>
      PolisApi.getOrganization({
        client: this.client,
        path: { organizationId },
      }),
    );
    if (!result) {
      return null;
    }

    return {
      id: result.id,
      status: organizationStatus(result.status),
      version: result.version,
    };
  }

  async getProject(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectState | null> {
    const result = await this.call(() =>
      PolisApi.getProject({
        client: this.client,
        path: { organizationId, projectId },
      }),
    );
    if (!result) {
      return null;
    }

    return {
      id: result.id,
      organizationId: result.organizationId,
      status: result.status,
      version: result.version,
    };
  }

  async getDepartment(
    organizationId: string,
    departmentId: string,
  ): Promise<GroupState | null> {
    const result = await this.call(() =>
      PolisApi.getDepartment({
        client: this.client,
        path: { organizationId, departmentId },
      }),
    );
    return result
      ? {
          id: result.id,
          organizationId: result.organizationId,
          status: result.status,
        }
      : null;
  }

  async getPerson(
    organizationId: string,
    personId: string,
  ): Promise<PersonState | null> {
    const result = await this.call(() =>
      PolisApi.getPerson({
        client: this.client,
        path: { organizationId, personId },
      }),
    );
    return result
      ? {
          id: result.id,
          organizationId: result.organizationId,
          name: result.name,
          email: result.email,
          userId: result.userId,
        }
      : null;
  }

  async getTeam(
    organizationId: string,
    teamId: string,
  ): Promise<GroupState | null> {
    const result = await this.call(() =>
      PolisApi.getTeam({
        client: this.client,
        path: { organizationId, teamId },
      }),
    );
    return result
      ? {
          id: result.id,
          organizationId: result.organizationId,
          status: result.status,
        }
      : null;
  }

  /**
   * The body of a 2xx, null for a 404, `PolisUnavailableError` otherwise.
   * A refused service token (401) is dropped and the call retried once with
   * a fresh one.
   */
  private async call<T>(
    request: () => Promise<{
      data?: T;
      error?: unknown;
      response?: Response;
    }>,
  ): Promise<T | null> {
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      try {
        const { data, error, response } = await request();
        if (!response) {
          // The generated client returns a failed fetch (no connection, a
          // timeout) as `error` instead of throwing it: retried below.
          throw new NoAnswer(error);
        }
        if (response.status === 404) {
          return null;
        }
        if (response.status === 401 && !refreshed) {
          refreshed = true;
          attempt--;
          this.tokens.invalidate();
          continue;
        }
        if (!response.ok || data === undefined) {
          this.logger.warn(`Polis answered ${response.status}`);
          throw new PolisUnavailableError(`HTTP ${response.status}`);
        }
        return data;
      } catch (error) {
        if (error instanceof PolisUnavailableError) {
          throw error;
        }
        if (attempt >= 2) {
          const reason = fetchFailure(
            error instanceof NoAnswer ? error.error : error,
          );
          this.logger.warn(`Polis didn't answer: ${reason}`);
          throw new PolisUnavailableError(reason);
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

/**
 * An organization being deleted, or deleted, takes nothing new, as if
 * suspended (docs/deletion.md).
 */
function organizationStatus(status: string): 'active' | 'suspended' {
  return status === 'active' ? 'active' : 'suspended';
}

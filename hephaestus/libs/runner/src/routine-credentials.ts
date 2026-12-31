import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  AccessControl,
  type ApiTypes,
  type DomainEvent,
  OnDomainEvent,
  type PistisEvents,
  SecretStore,
  SecretStoreUnavailableError,
} from '@hephaestus/core';

import { RunnerFailure } from './runner.errors.js';

/** Where a person's routine token lives in OpenBao (../docs/routines.md). */
export function routineCredentialPath(
  userId: string,
  routineId: string,
): string {
  return `users/${userId}/claude-routines/${routineId}`;
}

const UNAVAILABLE: Record<SecretStoreUnavailableError['reason'], string> = {
  'not-configured':
    "Routine tokens can't be kept: OpenBao isn't configured for Hephaestus (OPENBAO_ADDR and OPENBAO_TOKEN).",
  refused:
    "Routine tokens can't be kept: OpenBao refused Hephaestus's token (OPENBAO_TOKEN).",
  unreachable:
    "Routine tokens can't be reached right now: OpenBao isn't answering. Try again in a moment.",
};

/**
 * People's Claude Code routine tokens (../docs/routines.md), in OpenBao
 * under their own user: only a person's own token sets, reads or removes
 * one, and only the runs of that person's routine agent use it.
 */
@Injectable()
export class RoutineCredentials {
  private readonly logger = new Logger(RoutineCredentials.name);

  constructor(
    private readonly secrets: SecretStore,
    private readonly access: AccessControl,
  ) {}

  async get(routineId: string): Promise<ApiTypes.RoutineCredentialResponse> {
    const secret = await this.call(() =>
      this.secrets.read(routineCredentialPath(this.user(), routineId)),
    );
    return responseOf(routineId, secret);
  }

  async set(
    routineId: string,
    token: string,
  ): Promise<ApiTypes.RoutineCredentialResponse> {
    const secret = {
      value: token,
      hint: `…${token.slice(-4)}`,
      updatedAt: new Date().toISOString(),
    };
    await this.call(() =>
      this.secrets.write(routineCredentialPath(this.user(), routineId), secret),
    );
    return responseOf(routineId, secret);
  }

  async remove(routineId: string): Promise<void> {
    await this.call(() =>
      this.secrets.delete(routineCredentialPath(this.user(), routineId)),
    );
  }

  /**
   * The owner's token for a run. None is a failure retrying won't fix;
   * OpenBao not answering is retried.
   */
  async tokenFor(ownerUserId: string, routineId: string): Promise<string> {
    let secret: Record<string, unknown> | null;
    try {
      secret = await this.secrets.read(
        routineCredentialPath(ownerUserId, routineId),
      );
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        throw new RunnerFailure(
          `The routine's token couldn't be read: ${error.message}`,
          'infrastructure',
          error.reason === 'unreachable',
        );
      }
      throw error;
    }
    const value = secret?.value;
    if (typeof value !== 'string' || value === '') {
      throw new RunnerFailure(
        `Routine ${routineId} has no token: its owner sets it in Iris`,
        'access_denied',
      );
    }
    return value;
  }

  /**
   * An erased account's routine tokens (../docs/deletion.md): every one
   * under the person's own folder, whichever routine it was for. OpenBao
   * not answering fails the event, which is delivered again; no OpenBao
   * configured means none could have been kept.
   */
  @OnDomainEvent('pistis.user.deleted')
  async onUserDeleted(
    event: DomainEvent<PistisEvents.UserDeleted>,
  ): Promise<void> {
    const folder = `users/${event.payload.userId}/claude-routines/`;
    let names: string[];
    try {
      names = await this.secrets.list(folder);
    } catch (error) {
      if (
        error instanceof SecretStoreUnavailableError &&
        error.reason === 'not-configured'
      ) {
        return;
      }
      throw error;
    }
    for (const name of names.filter((name) => !name.endsWith('/'))) {
      await this.secrets.delete(`${folder}${name}`);
    }
    if (names.length > 0) {
      this.logger.log(
        `Deleted ${names.length} routine token(s) of erased user ${event.payload.userId}`,
      );
    }
  }

  private user(): string {
    const principal = this.access.principal();
    if (principal.subType !== 'user' || principal.sessionId) {
      throw new ForbiddenException(
        "A routine's token is its owner's: only their own sign-in manages it",
      );
    }
    return principal.sub;
  }

  private async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        this.logger.warn(`Routine token store failed: ${error.message}`);
        throw new ServiceUnavailableException(UNAVAILABLE[error.reason]);
      }
      throw error;
    }
  }
}

function responseOf(
  routineId: string,
  secret: Record<string, unknown> | null,
): ApiTypes.RoutineCredentialResponse {
  const configured = typeof secret?.value === 'string' && secret.value !== '';
  return {
    routineId,
    configured,
    hint: configured && typeof secret.hint === 'string' ? secret.hint : null,
    updatedAt:
      configured && typeof secret.updatedAt === 'string'
        ? secret.updatedAt
        : null,
  };
}

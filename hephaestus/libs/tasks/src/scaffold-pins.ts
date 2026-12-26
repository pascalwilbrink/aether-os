import { ServiceUnavailableException } from '@nestjs/common';

import {
  ArcheionApi,
  createArcheionHttpClient,
  fetchFailure,
  type ApiTypes,
  type ServiceTokens,
} from '@hephaestus/core';

import { TaskScaffoldInvalidError } from './task.errors.js';

/**
 * Pins a new task's scaffold (docs/archeion.md, Scaffolds on tasks):
 * Archeion composes it with its parameters, checking that the version is
 * the organization's and usable (published or deprecated), that it makes
 * files (resources are left out: a provisioning plan makes them), that it
 * composes to the `inputsSha256` asked for, if any, and that the
 * parameters satisfy its schema; the
 * task keeps the exact version and the parameters after defaults, so every
 * execution renders the same files. Refusals are `TASK_SCAFFOLD_INVALID`.
 */
export abstract class ScaffoldPins {
  abstract pin(
    organizationId: string,
    request: ApiTypes.TaskScaffoldRequest,
  ): Promise<ApiTypes.TaskScaffold>;
}

/** No `ARCHEION_URL`: a task can't have a scaffold. */
export class NoScaffoldPins extends ScaffoldPins {
  pin(): Promise<ApiTypes.TaskScaffold> {
    return Promise.reject(
      new TaskScaffoldInvalidError(
        "Scaffolds aren't available here: Hephaestus has no Archeion configured.",
      ),
    );
  }
}

interface Problem {
  detail?: string;
  code?: string;
  problems?: { path: string; message: string }[];
}

/** Archeion's `POST …/compositions`, with Hephaestus's own token (`platform:read`). */
export class ArcheionScaffoldPins extends ScaffoldPins {
  constructor(
    private readonly baseUrl: string,
    private readonly serviceTokens: ServiceTokens,
    private readonly timeoutMs = 10_000,
  ) {
    super();
  }

  async pin(
    organizationId: string,
    request: ApiTypes.TaskScaffoldRequest,
  ): Promise<ApiTypes.TaskScaffold> {
    if (
      (request.templateVersionId === undefined) ===
      (request.ref === undefined)
    ) {
      throw new TaskScaffoldInvalidError(
        'A scaffold names exactly one of templateVersionId and ref.',
      );
    }
    const composition = await this.compose(organizationId, {
      source: request.templateVersionId
        ? { versionId: request.templateVersionId }
        : { ref: request.ref as string },
      parameters: request.parameters ?? {},
    });
    const root = composition.nodes[0];
    const named = `${root.kind} ${root.name}@${root.version}`;
    if (root.status === 'draft') {
      throw new TaskScaffoldInvalidError(
        `${named} is a draft: a task's scaffold is a published or deprecated version.`,
      );
    }
    if (
      request.inputsSha256 !== undefined &&
      request.inputsSha256 !== composition.inputsSha256
    ) {
      throw new TaskScaffoldInvalidError(
        `${named} no longer composes to what its plan showed (inputsSha256 ${request.inputsSha256}): a version it depends on changed. Make the plan again.`,
      );
    }
    if (composition.files.length === 0) {
      throw new TaskScaffoldInvalidError(
        `${named} makes no files with these parameters.`,
      );
    }
    return {
      templateVersionId: root.versionId,
      kind: root.kind,
      name: root.name,
      version: root.version,
      parameters: root.parameters,
      path: request.path ?? null,
      inputsSha256: composition.inputsSha256,
    };
  }

  private async compose(
    organizationId: string,
    body: ArcheionApi.RenderRequest,
    renewed = false,
  ): Promise<ArcheionApi.CompositionResponse> {
    let token: string;
    try {
      token = await this.serviceTokens.token();
    } catch (error) {
      throw unavailable(`no token from Pistis (${String(error)})`);
    }
    const client = createArcheionHttpClient({
      baseUrl: this.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => token,
    });
    let result: { data?: unknown; error?: unknown; response?: Response };
    try {
      result = await ArcheionApi.composeVersion({
        client,
        path: { organizationId },
        body,
      });
    } catch (error) {
      throw unavailable(fetchFailure(error));
    }
    const status = result.response?.status ?? 0;
    if (status === 200 && result.data) {
      return result.data as ArcheionApi.CompositionResponse;
    }
    if (status === 401 && !renewed) {
      this.serviceTokens.invalidate();
      return this.compose(organizationId, body, true);
    }
    const problem = (result.error ?? {}) as Problem;
    if (status === 404) {
      throw new TaskScaffoldInvalidError(
        `Archeion has no such template or starter kit in the organization: ${problem.detail ?? 'not found'}.`,
      );
    }
    if (status === 400 || status === 409) {
      const problems = (problem.problems ?? [])
        .slice(0, 10)
        .map((p) => `${p.path}: ${p.message}`);
      throw new TaskScaffoldInvalidError(
        [
          `Archeion refused the scaffold: ${problem.detail ?? `HTTP ${status}`}`,
          ...problems,
        ].join('\n- '),
      );
    }
    throw unavailable(
      result.response ? `HTTP ${status}` : fetchFailure(result.error),
    );
  }
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(`Archeion is unavailable: ${reason}`);

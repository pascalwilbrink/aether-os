import type { ApiTypes } from '@hephaestus/core';
import { RunnerFailure, ScaffoldRenderer } from '@hephaestus/runner';
import type { RenderedScaffold } from '@hephaestus/runner';
import type { TaskResponse } from '@hephaestus/tasks';
import { ScaffoldPins, TaskScaffoldInvalidError } from '@hephaestus/tasks';

/** A template version of Archeion's, as each test sets it up (`add`). */
export interface FakeScaffoldVersion {
  kind: 'template' | 'starter-kit';
  name: string;
  version: string;
  /** Filled in under the request's parameters, as Archeion's defaults. */
  defaults?: Record<string, unknown>;
}

/**
 * Archeion's compositions as `ArcheionScaffoldPins` uses them: a version
 * the test added is pinned with its defaults under the request's
 * parameters; anything else is `TASK_SCAFFOLD_INVALID`. `requests` records
 * every pin asked for.
 */
export class FakeScaffoldPins extends ScaffoldPins {
  readonly versions = new Map<string, FakeScaffoldVersion>();
  readonly requests: ApiTypes.TaskScaffoldRequest[] = [];

  add(versionId: string, version: FakeScaffoldVersion): void {
    this.versions.set(versionId, version);
  }

  pin(
    _organizationId: string,
    request: ApiTypes.TaskScaffoldRequest,
  ): Promise<ApiTypes.TaskScaffold> {
    this.requests.push(request);
    const id = request.templateVersionId;
    const version = id ? this.versions.get(id) : undefined;
    if (!id || !version) {
      return Promise.reject(
        new TaskScaffoldInvalidError(
          `Archeion has no version ${id ?? request.ref}`,
        ),
      );
    }
    return Promise.resolve({
      templateVersionId: id,
      kind: version.kind,
      name: version.name,
      version: version.version,
      parameters: { ...version.defaults, ...request.parameters },
      path: request.path ?? null,
      inputsSha256: 'a'.repeat(64),
    });
  }
}

/** Archeion's zip renders: a test sets what comes back (`next`) or a failure. */
export class FakeScaffoldRenderer extends ScaffoldRenderer {
  next: RenderedScaffold | null = null;
  failure: RunnerFailure | null = null;
  readonly renders: { taskId: string; token: string }[] = [];

  render(
    task: TaskResponse,
    _scaffold: ApiTypes.TaskScaffold,
    token: string,
  ): Promise<RenderedScaffold> {
    this.renders.push({ taskId: task.id, token });
    if (this.failure) return Promise.reject(this.failure);
    if (!this.next) {
      return Promise.reject(
        new RunnerFailure('No render set up', 'scaffold_failed'),
      );
    }
    return Promise.resolve(this.next);
  }
}

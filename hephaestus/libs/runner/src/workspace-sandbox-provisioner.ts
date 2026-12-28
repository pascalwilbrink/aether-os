import { Inject, Injectable, Logger } from '@nestjs/common';

import { sandboxRuntimeProblems, type SandboxLimits } from '@hephaestus/core';
import { WorkspacesService } from '@hephaestus/workspaces';

import { RunnerFailure } from './runner.errors.js';
import { SandboxDriver } from './sandbox-driver.js';
import {
  SandboxProvisioner,
  type Sandbox,
  SANDBOX_PURPOSES,
  type SandboxPurpose,
  type SandboxRelease,
  type SandboxRequest,
} from './sandbox-provisioner.js';

export const SANDBOX_OPTIONS = Symbol('SANDBOX_OPTIONS');

/**
 * The platform's sandbox settings (`SANDBOX_*`): `image`, `memoryMb` and
 * `workspaceMb` are the defaults an agent version's runtime may change
 * within `limits`.
 */
export interface SandboxOptions {
  image: string;
  user: string;
  cpus: number;
  memoryMb: number;
  pidsLimit: number;
  workspaceMb: number;
  limits: SandboxLimits;
  /** Hosts every `restricted` sandbox may reach (`SANDBOX_ALLOWED_HOSTS`). */
  allowedHosts: string[];
  /** How long a sandbox may live: provisioning plus run timeouts. */
  lifetimeMs: number;
}

const WORKING_DIRECTORY = '/workspace';

/**
 * Sandboxes as workspaces (Hephaestus stays the source of truth for
 * workspace state, ../CLAUDE.md): each execution whose agent version needs
 * a sandbox gets a workspace (`requested` → `provisioning` → `ready` →
 * `in_use`, then `stopping` → `destroyed`, or `failed`), backed by a
 * sandbox from the `SandboxDriver`. The workspace's `executionId` ties the
 * two, so a sandbox can always be found and destroyed, even when its
 * execution ended before the reference was stored.
 */
@Injectable()
export class WorkspaceSandboxProvisioner extends SandboxProvisioner {
  private readonly logger = new Logger(WorkspaceSandboxProvisioner.name);

  constructor(
    private readonly workspaces: WorkspacesService,
    private readonly driver: SandboxDriver,
    @Inject(SANDBOX_OPTIONS) private readonly options: SandboxOptions,
  ) {
    super();
  }

  async provision({
    task,
    executionId,
    agentVersion,
    purpose,
    signal,
  }: SandboxRequest): Promise<Sandbox | null> {
    if (!agentVersion.runtime.sandboxRequired) {
      return null;
    }
    const { runtime } = agentVersion;
    const sandboxId = purpose
      ? secondSandboxId(executionId, purpose)
      : executionId;
    // Checked when Agora created the version; the limits may have changed.
    const problems = sandboxRuntimeProblems(runtime, this.options.limits);
    if (problems.length > 0) {
      throw new RunnerFailure(problems.join(' '), 'infrastructure', false);
    }
    const image = runtime.sandboxImage ?? this.options.image;
    const memoryMb = runtime.sandboxMemoryMb ?? this.options.memoryMb;
    const workspaceMb = runtime.sandboxWorkspaceMb ?? this.options.workspaceMb;
    const { organizationId } = task;
    const restricted = runtime.networkAccess === 'restricted';
    const allowedHosts = restricted
      ? [
          ...new Set([
            ...this.options.allowedHosts,
            ...(runtime.allowedHosts ?? []),
          ]),
        ]
      : [];
    const workspace = await this.workspaces.createForExecution(organizationId, {
      projectId: task.projectId,
      executionId,
      sandbox: {
        provider: this.driver.provider,
        image,
        cpuLimit: this.options.cpus,
        memoryLimitMb: memoryMb,
        networkAccess: restricted ? 'restricted' : 'none',
        ...(restricted ? { allowedHosts } : {}),
      },
      workingDirectory: WORKING_DIRECTORY,
      expiresAt: new Date(Date.now() + this.options.lifetimeMs).toISOString(),
    });
    await this.workspaces.startProvisioning(organizationId, workspace.id);

    try {
      const created = await this.driver.create(
        {
          sandboxId,
          image,
          user: this.options.user,
          cpus: this.options.cpus,
          memoryMb,
          pidsLimit: this.options.pidsLimit,
          workspaceMb,
          workingDirectory: WORKING_DIRECTORY,
          labels: {
            'aether-os.organization-id': organizationId,
            'aether-os.project-id': task.projectId,
            'aether-os.task-id': task.id,
            'aether-os.execution-id': executionId,
            'aether-os.workspace-id': workspace.id,
          },
          network: restricted
            ? { access: 'restricted', allowedHosts }
            : { access: 'none' },
        },
        signal,
      );
      await this.workspaces.markReady(organizationId, workspace.id, {
        provider: this.driver.provider,
        resourceId: created.resourceId,
      });
      await this.workspaces.acquireForExecution(organizationId, workspace.id);
      return {
        reference: {
          provider: this.driver.provider,
          workspaceId: workspace.id,
          resourceId: created.resourceId,
        },
        agentSandbox: created.agentSandbox,
        exec: (command, options) =>
          this.driver.exec(sandboxId, command, options),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.driver.remove(sandboxId).catch(() => undefined);
      await this.workspaces
        .markFailed(organizationId, workspace.id, message)
        .catch(() => undefined);
      throw new RunnerFailure(
        `The sandbox could not be created: ${message}`,
        'infrastructure',
      );
    }
  }

  async destroy({
    organizationId,
    executionId,
    reference,
    purpose,
  }: SandboxRelease): Promise<void> {
    const active = await this.workspaces.activeForExecution(
      organizationId,
      executionId,
    );
    const workspaces = purpose
      ? active.filter(({ id }) => id === reference?.workspaceId)
      : active;
    if (workspaces.length === 0) {
      // Never got as far as a workspace (or already destroyed).
      return;
    }
    // What it tried to reach and wasn't allowed to, before the proxy goes.
    const sandboxId = purpose
      ? secondSandboxId(executionId, purpose)
      : executionId;
    const blockedHosts = await this.driver
      .blockedHosts(sandboxId)
      .catch((error: unknown) => {
        this.logger.warn(`Blocked hosts unknown: ${String(error)}`);
        return [];
      });
    await this.driver.remove(sandboxId);
    if (!purpose && workspaces.length > 1) {
      // A review or a routine's checks were going on when it ended.
      for (const other of SANDBOX_PURPOSES) {
        await this.driver.remove(secondSandboxId(executionId, other));
      }
    }
    for (const workspace of workspaces) {
      if (blockedHosts.length > 0) {
        await this.workspaces.recordBlockedHosts(
          organizationId,
          workspace.id,
          blockedHosts,
        );
      }
      try {
        if (workspace.status !== 'stopping') {
          await this.workspaces.destroyForExecution(
            organizationId,
            workspace.id,
          );
        }
        await this.workspaces.markDestroyed(organizationId, workspace.id);
      } catch (error) {
        // Not destroyable from its state (requested, provisioning): failed.
        this.logger.debug(
          `Workspace ${workspace.id} ends as failed: ${String(error)}`,
        );
        await this.workspaces.markFailed(
          organizationId,
          workspace.id,
          'Its execution ended before it was ready',
        );
      }
    }
  }
}

/** An execution's second sandbox: its reviewing agent's, or its checks'. */
function secondSandboxId(executionId: string, purpose: SandboxPurpose): string {
  return `${executionId}-${purpose}`;
}

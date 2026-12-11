import { describe, expect, it } from 'vitest';

import type { ApiTypes, AgentVersion } from '@hephaestus/core';
import type { WorkspacesService } from '@hephaestus/workspaces';

import { RunnerFailure } from './runner.errors.js';
import {
  SandboxDriver,
  type CreatedSandbox,
  type SandboxSpec,
} from './sandbox-driver.js';
import type { SandboxRequest } from './sandbox-provisioner.js';
import {
  WorkspaceSandboxProvisioner,
  type SandboxOptions,
} from './workspace-sandbox-provisioner.js';

const options: SandboxOptions = {
  image: 'node:22-slim',
  user: '1000:1000',
  cpus: 1,
  memoryMb: 2048,
  pidsLimit: 256,
  workspaceMb: 1024,
  allowedHosts: [],
  lifetimeMs: 600_000,
  limits: {
    defaultImage: 'node:22-slim',
    images: ['ghcr.io/example/dev-sandbox:1'],
    maxMemoryMb: 8192,
    maxWorkspaceMb: 4096,
  },
};

class RecordingDriver extends SandboxDriver {
  readonly provider = 'test';
  readonly specs: SandboxSpec[] = [];

  create(spec: SandboxSpec): Promise<CreatedSandbox> {
    this.specs.push(spec);
    return Promise.resolve({
      resourceId: 'container',
      agentSandbox: {} as CreatedSandbox['agentSandbox'],
    });
  }
  remove(): Promise<void> {
    return Promise.resolve();
  }
  exec(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  blockedHosts(): Promise<string[]> {
    return Promise.resolve([]);
  }
  ping(): Promise<void> {
    return Promise.resolve();
  }
}

function recordingWorkspaces() {
  const sandboxes: unknown[] = [];
  const workspaces = {
    createForExecution: (_: string, request: { sandbox: unknown }) => {
      sandboxes.push(request.sandbox);
      return Promise.resolve({ id: 'workspace' });
    },
    startProvisioning: () => Promise.resolve(),
    markReady: () => Promise.resolve(),
    acquireForExecution: () => Promise.resolve(),
    markFailed: () => Promise.resolve(),
  } as unknown as WorkspacesService;
  return { workspaces, sandboxes };
}

function request(
  runtime: Partial<ApiTypes.AgentRuntimeConfiguration>,
): SandboxRequest {
  return {
    task: {
      id: 'task',
      organizationId: 'organization',
      projectId: 'project',
    } as SandboxRequest['task'],
    executionId: 'execution',
    agentVersion: {
      runtime: {
        provider: 'mastra',
        executionMode: 'coding',
        sandboxRequired: true,
        ...runtime,
      },
    } as AgentVersion,
    signal: new AbortController().signal,
  };
}

describe('WorkspaceSandboxProvisioner', () => {
  it('gives a sandbox the platform defaults', async () => {
    const driver = new RecordingDriver();
    const { workspaces, sandboxes } = recordingWorkspaces();
    const provisioner = new WorkspaceSandboxProvisioner(
      workspaces,
      driver,
      options,
    );

    await provisioner.provision(request({}));

    expect(driver.specs[0]).toMatchObject({
      image: 'node:22-slim',
      memoryMb: 2048,
      workspaceMb: 1024,
    });
    expect(sandboxes[0]).toMatchObject({
      image: 'node:22-slim',
      memoryLimitMb: 2048,
    });
  });

  it("gives a sandbox its version's image and sizes", async () => {
    const driver = new RecordingDriver();
    const { workspaces, sandboxes } = recordingWorkspaces();
    const provisioner = new WorkspaceSandboxProvisioner(
      workspaces,
      driver,
      options,
    );

    await provisioner.provision(
      request({
        sandboxImage: 'ghcr.io/example/dev-sandbox:1',
        sandboxMemoryMb: 6144,
        sandboxWorkspaceMb: 4096,
      }),
    );

    expect(driver.specs[0]).toMatchObject({
      image: 'ghcr.io/example/dev-sandbox:1',
      memoryMb: 6144,
      workspaceMb: 4096,
    });
    expect(sandboxes[0]).toMatchObject({
      image: 'ghcr.io/example/dev-sandbox:1',
      memoryLimitMb: 6144,
    });
  });

  it("refuses, without retrying, settings Hephaestus doesn't allow (any more)", async () => {
    const driver = new RecordingDriver();
    const { workspaces, sandboxes } = recordingWorkspaces();
    const provisioner = new WorkspaceSandboxProvisioner(
      workspaces,
      driver,
      options,
    );

    const failure = await provisioner
      .provision(
        request({ sandboxImage: 'evil/image:latest', sandboxMemoryMb: 9000 }),
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RunnerFailure);
    expect(failure).toMatchObject({
      reason: 'infrastructure',
      retryable: false,
    });
    expect((failure as Error).message).toContain('evil/image:latest');
    expect((failure as Error).message).toContain('9000 MiB');
    expect(driver.specs).toHaveLength(0);
    expect(sandboxes).toHaveLength(0);
  });
});

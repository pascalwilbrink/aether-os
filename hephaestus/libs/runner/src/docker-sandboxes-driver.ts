import {
  MastraSandbox,
  type CommandResult,
  type ExecuteCommandOptions,
  type ProviderStatus,
} from '@mastra/core/workspace';

import { randomUUID } from 'node:crypto';

import {
  DockerSandboxesClient,
  DockerSandboxesError,
} from './docker-sandboxes-client.js';
import {
  SandboxDriver,
  type CreatedSandbox,
  type SandboxExecOptions,
  type SandboxExecResult,
  type SandboxNetwork,
  type SandboxSpec,
} from './sandbox-driver.js';

/** How the driver uses Docker Sandboxes (`DOCKER_SANDBOXES_*`). */
export interface DockerSandboxesOptions {
  /**
   * Seconds a sandbox may live at most (`timeout_seconds`, deleted after),
   * in case Hephaestus never removes it; longer than any run.
   */
  maxLifetimeSeconds: number;
  /** How long creating one may take, operations included. */
  createTimeoutMs: number;
  /** `SANDBOX_USER`, for sandboxes this instance didn't create. */
  user: string;
}

const DEFAULT_OPTIONS: DockerSandboxesOptions = {
  maxLifetimeSeconds: 6 * 60 * 60,
  createTimeoutMs: 5 * 60_000,
  user: '1000:1000',
};

interface ApiSandbox {
  id: string;
  display_name?: string;
  status: string;
}

interface Features {
  actions?: Record<string, { served?: boolean; inputs?: string[] } | undefined>;
}

interface EffectivePolicy {
  effective: {
    mode: string;
    allow_networks: { network: string; layer: string }[];
    deny_networks: { network: string; layer: string }[];
  };
}

/**
 * Sandboxes in Docker Sandboxes' microVMs (`SANDBOX_DRIVER=docker-sandboxes`,
 * ../CLAUDE.md step 6: the production sandbox): Docker Cloud Sandboxes, or the
 * local `sbx` daemon, through its HTTP API (`docker-sandboxes-client.ts`).
 *
 * Each sandbox is a VM with its own kernel, filesystem and Docker daemon, so
 * the container hardening of `DockerSandboxDriver` (capabilities, read-only
 * root, PID limits) is replaced by the hypervisor; commands still run as
 * `SANDBOX_USER`, never root. The image is a **workload kit** (`spec.image`,
 * an OCI reference such as `docker.io/sbx/shell:latest`): `SANDBOX_IMAGE`
 * and `SANDBOX_IMAGES` name kits with this driver.
 *
 * Network: every outbound connection goes through Docker's proxy, which
 * denies what no policy allows. A `restricted` sandbox gets a policy of its
 * own (`aether-<sandboxId>`, attached at creation) allowing its hosts on
 * ports 80 and 443. Docker combines it with the account's policies (an
 * allow there can't be narrowed), so the account must deny by default
 * (`sbx --cloud policy init deny-all`): after creating a sandbox the driver
 * reads the policy it enforces and removes it unless nothing but its own
 * rules allows anything (`none`: nothing at all), failing closed.
 *
 * Bytes in and out (`exec`): the API's exec takes no standard input and
 * returns at most 4 MiB, so standard input goes in as a file and standard
 * output comes back as one (Docker's file transfer API).
 */
export class DockerSandboxesDriver extends SandboxDriver {
  readonly provider = 'docker-sandboxes';
  /** sandboxId → the API's ID, for this instance; else found by name. */
  private readonly ids = new Map<string, string>();
  /** sandboxId → the user it was created for. */
  private readonly users = new Map<string, string>();
  private features?: Promise<Features>;

  constructor(
    private readonly client: DockerSandboxesClient,
    private readonly options: DockerSandboxesOptions = DEFAULT_OPTIONS,
  ) {
    super();
  }

  /** Whether the API answers, for `/health`. */
  async ping(): Promise<{ actions: number }> {
    const { body } = await this.client.json<Features>('GET', '/v0/features');
    return { actions: Object.keys(body.actions ?? {}).length };
  }

  async create(
    spec: SandboxSpec,
    signal: AbortSignal,
  ): Promise<CreatedSandbox> {
    if (/^(0|root)(:|$)/.test(spec.user)) {
      throw new Error('Sandboxes never run as root');
    }
    const features = await this.requireFeatures(spec.network);
    const name = sandboxName(spec.sandboxId);
    const existing = await this.find(spec.sandboxId);
    let id: string;
    if (existing) {
      id = existing.id;
    } else {
      const policyId =
        spec.network.access === 'restricted'
          ? await this.ensurePolicy(spec.sandboxId, spec.network.allowedHosts)
          : undefined;
      const inputs = features.actions?.['sandbox.create']?.inputs ?? [];
      const created = await this.client.json<ApiSandbox>(
        'POST',
        '/v0/sandboxes',
        {
          signal,
          headers: { 'idempotency-key': `aether-${spec.sandboxId}` },
          json: {
            display_name: name,
            kits: [{ ref: spec.image }],
            // Nothing from Hephaestus's environment.
            environment: { HOME: spec.workingDirectory },
            labels: limitLabels(spec.labels),
            resources: {
              cpus: Math.max(1, Math.ceil(spec.cpus)),
              memory_mib: spec.memoryMb,
            },
            timeout_seconds: this.options.maxLifetimeSeconds,
            ...(inputs.includes('on_timeout') ? { on_timeout: 'delete' } : {}),
            ...(policyId ? { policy_ids: [policyId] } : {}),
          },
        },
      );
      id = created.body.id;
      const location = created.headers.location;
      if (created.status === 202 && location) {
        await this.client.waitFor(
          location,
          signal,
          this.options.createTimeoutMs,
        );
      }
    }
    this.ids.set(spec.sandboxId, id);
    this.users.set(spec.sandboxId, spec.user);

    try {
      signal.throwIfAborted();
      await this.assertNetwork(id, spec.network);
      // The working directory, owned by the sandbox's user (Hephaestus's
      // own command: the agent's run as that user).
      const setup = await this.run(
        id,
        [
          'sh',
          '-c',
          `mkdir -p "$1" && chown "$2" "$1" && chmod 0700 "$1"`,
          'sh',
          spec.workingDirectory,
          spec.user,
        ],
        { user: 'root' },
      );
      if (setup.exitCode !== 0) {
        throw new Error(
          `The sandbox's working directory could not be made: ${setup.stderr}`,
        );
      }
      const agentSandbox = new DockerSandboxesSandbox(
        spec.sandboxId,
        spec.workingDirectory,
        (command, options) => this.exec(spec.sandboxId, command, options),
      );
      await agentSandbox.start();
      return { resourceId: id, agentSandbox };
    } catch (error) {
      await this.remove(spec.sandboxId);
      throw error;
    }
  }

  async remove(sandboxId: string): Promise<void> {
    const id = this.ids.get(sandboxId) ?? (await this.find(sandboxId))?.id;
    if (id) {
      try {
        const deleted = await this.client.send(
          'DELETE',
          `/v0/sandboxes/${encodeURIComponent(id)}`,
          { query: { force: 'true' } },
        );
        const location = deleted.headers.location;
        if (deleted.status === 202 && typeof location === 'string') {
          await this.client.waitFor(
            location,
            AbortSignal.timeout(this.options.createTimeoutMs),
            this.options.createTimeoutMs,
          );
        }
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    this.ids.delete(sandboxId);
    this.users.delete(sandboxId);
    // Its policy goes with it (attached only to it).
    for (const policy of await this.policiesNamed(policyName(sandboxId))) {
      try {
        await this.client.send(
          'DELETE',
          `/v0/policies/${encodeURIComponent(policy.id)}`,
        );
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
  }

  async blockedHosts(sandboxId: string): Promise<string[]> {
    const id = this.ids.get(sandboxId) ?? (await this.find(sandboxId))?.id;
    if (!id) return [];
    const hosts = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const { body } = await this.client.json<{
        policy_logs: { resource: string; decision: string }[];
        next_page_cursor?: string;
      }>('GET', `/v0/sandboxes/${encodeURIComponent(id)}/policy-logs`, {
        query: { filter: 'domain=network', limit: '100', page_cursor: cursor },
      });
      for (const log of body.policy_logs) {
        if (log.decision === 'blocked') hosts.add(hostOf(log.resource));
      }
      cursor = body.next_page_cursor;
      if (!cursor) break;
    }
    return [...hosts].sort();
  }

  async exec(
    sandboxId: string,
    command: string[],
    options: SandboxExecOptions = {},
  ): Promise<SandboxExecResult> {
    const id = this.ids.get(sandboxId) ?? (await this.find(sandboxId))?.id;
    if (!id) {
      throw new Error(`No sandbox ${sandboxId} in Docker Sandboxes`);
    }
    const base = `/tmp/aether-exec-${randomUUID()}`;
    const user = this.users.get(sandboxId) ?? this.options.user;
    if (options.stdin !== undefined) {
      await this.client.send(
        'PUT',
        `/v0/sandboxes/${encodeURIComponent(id)}/files/content`,
        {
          query: { path: `${base}.in`, mode: '0600' },
          body: options.stdin,
          timeoutMs: options.timeoutMs,
        },
      );
    }
    // Standard output to a file (any size), standard input from one.
    const wrapped = [
      'sh',
      '-c',
      `in="$1"; out="$2"; shift 2; if [ -f "$in" ]; then "$@" <"$in" >"$out"; else "$@" </dev/null >"$out"; fi; code=$?; rm -f "$in"; exit $code`,
      'sh',
      `${base}.in`,
      `${base}.out`,
      ...command,
    ];
    try {
      const result = await this.run(id, wrapped, {
        user,
        workingDirectory: options.workingDirectory,
        timeoutMs: options.timeoutMs ?? 60_000,
      });
      const stdout = await this.client
        .send('GET', `/v0/sandboxes/${encodeURIComponent(id)}/files/content`, {
          query: { path: `${base}.out` },
          timeoutMs: options.timeoutMs,
        })
        .then((response) => response.body)
        .catch((error: unknown) => {
          // The command may not have started (no shell): its stderr says why.
          if (isNotFound(error)) return Buffer.alloc(0);
          throw error;
        });
      return { exitCode: result.exitCode, stdout, stderr: result.stderr };
    } finally {
      await this.run(id, ['rm', '-f', `${base}.in`, `${base}.out`], {
        user,
      }).catch(() => undefined);
    }
  }

  /** The API's exec: to completion, output in Base64 (at most 4 MiB). */
  private async run(
    id: string,
    command: string[],
    options: {
      user?: string;
      workingDirectory?: string;
      env?: Record<string, string>;
      timeoutMs?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const timeoutMs = options.timeoutMs ?? 60_000;
    const { body } = await this.client.json<{
      exit_code: number;
      stdout: string;
      stderr: string;
    }>('POST', `/v0/sandboxes/${encodeURIComponent(id)}/exec`, {
      json: {
        cmd: command,
        ...(options.user ? { user: options.user } : {}),
        ...(options.workingDirectory
          ? { working_dir: options.workingDirectory }
          : {}),
        ...(options.env ? { env: options.env } : {}),
      },
      timeoutMs,
      signal: options.signal,
    });
    return {
      exitCode: body.exit_code,
      stdout: Buffer.from(body.stdout, 'base64').toString('utf8'),
      stderr: Buffer.from(body.stderr, 'base64').toString('utf8'),
    };
  }

  private async find(sandboxId: string): Promise<ApiSandbox | undefined> {
    const { body } = await this.client.json<{ sandboxes: ApiSandbox[] }>(
      'GET',
      '/v0/sandboxes',
      { query: { filter: `display_name=${sandboxName(sandboxId)}` } },
    );
    return body.sandboxes.find(
      ({ display_name, status }) =>
        display_name === sandboxName(sandboxId) && status !== 'deleting',
    );
  }

  /** A `restricted` sandbox's own policy: its hosts on ports 80 and 443. */
  private async ensurePolicy(
    sandboxId: string,
    allowedHosts: string[],
  ): Promise<string> {
    const [existing] = await this.policiesNamed(policyName(sandboxId));
    if (existing) return existing.id;
    const { body } = await this.client.json<{ id: string }>(
      'POST',
      '/v0/policies',
      {
        json: {
          display_name: policyName(sandboxId),
          description: `Aether-os: what sandbox ${sandboxId} may reach`,
          applies_to: 'attached_sandboxes',
          rules: [
            {
              display_name: 'Allowed hosts',
              decision: 'allow',
              actions: ['connect_tcp'],
              targets: allowedHosts.flatMap((host) => [
                `${host}:80`,
                `${host}:443`,
              ]),
            },
          ],
        },
      },
    );
    return body.id;
  }

  private async policiesNamed(name: string): Promise<{ id: string }[]> {
    const { body } = await this.client.json<{ policies: { id: string }[] }>(
      'GET',
      '/v0/policies',
      { query: { filter: `display_name=${name}` } },
    );
    return body.policies ?? [];
  }

  /**
   * Fails closed unless the sandbox enforces what was asked: Docker
   * combines the account's and the kit's policies with the sandbox's own,
   * and an allow there would widen it.
   */
  private async assertNetwork(
    id: string,
    network: SandboxNetwork,
  ): Promise<void> {
    const { body } = await this.client.json<EffectivePolicy>(
      'GET',
      `/v0/sandboxes/${encodeURIComponent(id)}/network-policy`,
    );
    const { mode, allow_networks: allowed } = body.effective;
    const foreign = allowed.filter(
      ({ layer }) => network.access === 'none' || layer !== 'attached',
    );
    if (mode === 'allow_all' || foreign.length > 0) {
      throw new Error(
        `The sandbox would allow more than ${
          network.access === 'none' ? 'nothing' : 'its allowed hosts'
        } (${
          mode === 'allow_all'
            ? 'every destination'
            : foreign
                .map((rule) => `${rule.network} from ${rule.layer}`)
                .join(', ')
        }): the account's network policy must deny by default (sbx --cloud policy init deny-all)`,
      );
    }
  }

  /** What this driver needs of the deployment, read once. */
  private async requireFeatures(network: SandboxNetwork): Promise<Features> {
    this.features ??= this.client
      .json<Features>('GET', '/v0/features')
      .then(({ body }) => body);
    let features: Features;
    try {
      features = await this.features;
    } catch (error) {
      this.features = undefined;
      throw error;
    }
    const served = (action: string) =>
      features.actions?.[action]?.served !== false &&
      features.actions?.[action] !== undefined;
    const missing = ['file.get_content', 'file.replace_content'].filter(
      (action) => !served(action),
    );
    if (
      network.access === 'restricted' &&
      !(features.actions?.['sandbox.create']?.inputs ?? []).includes(
        'policy_ids',
      )
    ) {
      missing.push('sandbox.create with policy_ids');
    }
    if (missing.length > 0) {
      throw new Error(
        `Docker Sandboxes doesn't serve what Hephaestus needs: ${missing.join(', ')}`,
      );
    }
    return features;
  }
}

/**
 * The sandbox as Mastra's workspace uses it: the agent's shell tool runs
 * each command through the driver's `exec` (no background processes).
 */
export class DockerSandboxesSandbox extends MastraSandbox {
  readonly name = 'docker-sandboxes';
  readonly provider = 'docker-sandboxes';
  status: ProviderStatus = 'pending';

  constructor(
    readonly id: string,
    workingDirectory: string,
    private readonly execute: (
      command: string[],
      options: SandboxExecOptions,
    ) => Promise<SandboxExecResult>,
  ) {
    super({ name: 'docker-sandboxes', workingDirectory });
  }

  /** The driver made it: nothing to start, stop or destroy here. */
  override start(): Promise<void> {
    this.status = 'running';
    return Promise.resolve();
  }

  override stop(): Promise<void> {
    this.status = 'stopped';
    return Promise.resolve();
  }

  override destroy(): Promise<void> {
    this.status = 'destroyed';
    return Promise.resolve();
  }

  override async executeCommand(
    command: string,
    args: string[] = [],
    options: ExecuteCommandOptions = {},
  ): Promise<CommandResult> {
    options.abortSignal?.throwIfAborted();
    const started = Date.now();
    const env = Object.entries({ ...this.getEnv(), ...options.env })
      .filter((entry): entry is [string, string] => entry[1] != null)
      .map(([key, value]) => `${key}=${value}`);
    const line = args.length
      ? `${command} ${args.map(shellQuote).join(' ')}`
      : command;
    try {
      const result = await this.execute(['env', ...env, 'sh', '-lc', line], {
        workingDirectory: options.cwd ?? this.workingDirectory,
        timeoutMs: options.timeout ?? 300_000,
      });
      const stdout = result.stdout.toString('utf8');
      if (stdout) options.onStdout?.(stdout);
      if (result.stderr) options.onStderr?.(result.stderr);
      return {
        success: result.exitCode === 0,
        exitCode: result.exitCode,
        stdout,
        stderr: result.stderr,
        executionTimeMs: Date.now() - started,
        command,
        args,
      };
    } catch (error) {
      const timedOut =
        error instanceof Error &&
        /didn't answer|longer than/.test(error.message);
      if (!timedOut) throw error;
      return {
        success: false,
        exitCode: 124,
        stdout: '',
        stderr: error.message,
        executionTimeMs: Date.now() - started,
        timedOut: true,
        command,
        args,
      };
    }
  }
}

function sandboxName(sandboxId: string): string {
  return `aether-${sandboxId}`;
}

function policyName(sandboxId: string): string {
  return `aether-${sandboxId}`;
}

/** The API's 32 labels, keys up to 128 bytes, values up to 256. */
function limitLabels(labels: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...labels, 'aether-os.sandbox': 'true' })
      .slice(0, 32)
      .map(([key, value]) => [key.slice(0, 128), value.slice(0, 256)]),
  );
}

/** A policy log's resource (`host:port` or a URL) as a host. */
function hostOf(resource: string): string {
  try {
    if (resource.includes('://')) return new URL(resource).hostname;
  } catch {
    // Not a URL.
  }
  return resource.replace(/:\d+$/, '');
}

function isNotFound(error: unknown): boolean {
  return error instanceof DockerSandboxesError && error.status === 404;
}

function shellQuote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value)
    ? value
    : `'${value.replace(/'/g, `'"'"'`)}'`;
}

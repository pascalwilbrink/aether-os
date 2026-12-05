import { createHash } from 'node:crypto';

import type * as pulumi from '@pulumi/pulumi';

import type { RouteSpec, WorkloadSpec } from './model.js';

/**
 * What a target makes for one service (CLAUDE.md, Components and targets).
 * `AetherService` calls it in this order: database, bus account, secrets,
 * route, migrations, workload. A target never knows a particular service.
 */
export interface ServiceTarget {
  /** A database owned by its own role; returns the secret with `username` and `password`. */
  database(service: string, database: string): string;
  /** A bus account limited by `busPermissions`; returns the secret with `username` and `password`. */
  busAccount(service: string): string;
  /** The `secrets` variables from OpenBao paths; returns the secret holding each under its name. */
  secrets(service: string, paths: Record<string, string>): string;
  /** A called service's URL inside the deployment. */
  serviceUrl(service: string): string;
  /** The public route; returns its URL. Called before `workload`. */
  route(route: RouteSpec): string;
  /** The image run once with `migrate`, finished before the workload changes. */
  migrationJob(spec: WorkloadSpec): pulumi.Resource;
  /** The service's containers. */
  workload(
    spec: WorkloadSpec,
    options: { public: boolean; after: pulumi.Resource[] },
  ): void;
}

/**
 * A service's RabbitMQ permissions (Proposal): everything under its own
 * name (`<service>.events`, `.commands` and its queues `<service>.*`), plus
 * what Krepis does with others' names: a consumer declares and binds to
 * another service's `.events` exchange, a sender declares and publishes to
 * the receiver's `.commands`, and retries go through the default exchange.
 * Narrower needs the services' subscriptions in the descriptor (open
 * question 6).
 */
export function busPermissions(service: string): {
  configure: string;
  write: string;
  read: string;
} {
  const own = `${service.replaceAll('-', '\\-')}\\..*`;
  return {
    configure: `^(${own}|[a-z0-9-]+\\.events|[a-z0-9-]+\\.commands)$`,
    write: `^(${own}|[a-z0-9-]+\\.commands|amq\\.default)$`,
    read: `^(${own}|[a-z0-9-]+\\.events)$`,
  };
}

/** `512Mi` → 512, `1Gi` → 1024 (MiB). */
export function mebibytes(memory: string): number {
  const match = /^(\d+)(Mi|Gi)$/.exec(memory);
  if (!match) throw new Error(`Not a memory size: ${memory}`);
  return Number(match[1]) * (match[2] === 'Gi' ? 1024 : 1);
}

/** `250m` → `0.25`, `1` → `1` (CPUs). */
export function cpus(cpu: string): string {
  return cpu.endsWith('m') ? String(Number(cpu.slice(0, -1)) / 1000) : cpu;
}

/** A short, stable suffix for a value (a Job per image). */
export const shortHash = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 8);

/** The `{key}` placeholders of an environment template, in order. */
export const placeholders = (template: string): string[] =>
  [...template.matchAll(/\{([a-z]+)\}/g)].map((match) => match[1]);

/** A public route's address. */
export const routeUrl = (
  scheme: string,
  domain: string,
  route: RouteSpec,
): string => `${scheme}://${route.host}.${domain}${route.path}`;

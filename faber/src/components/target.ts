import { createHash } from 'node:crypto';

import type * as pulumi from '@pulumi/pulumi';

import type { EnvVar, RoomsSpec, RouteSpec, WorkloadSpec } from './model.js';

/**
 * What a target makes for one service (CLAUDE.md, Components and targets).
 * `AetherService` calls it in this order: route, database, bus account,
 * secrets, migrations, workload. A target never knows a particular service.
 */
export interface ServiceTarget {
  /** A database owned by its own role; returns the secret with `username` and `password`. */
  database(service: string, database: string): string;
  /** A bus account limited by `busPermissions`; returns the secret with `username` and `password`. */
  busAccount(service: string): string;
  /** An app's `secrets` variables from OpenBao paths; returns the secret holding each under its name. */
  secrets(service: string, paths: Record<string, string>): string;
  /**
   * How a NestJS service signs in to OpenBao to load its own secrets when
   * it starts (Krepis's `loadOwnSecrets`): its variables. Kubernetes: a
   * service account and `OPENBAO_ROLE` (Kubernetes auth); Docker: its own
   * token, read by Pulumi (`OPENBAO_TOKEN`).
   */
  openbaoIdentity(service: string): EnvVar[];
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

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;

/** The `{key}` placeholders of an environment template, in order. */
export const placeholders = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER)].map((match) => match[1]);

/** A template with each placeholder replaced (values taken literally). */
export const fillTemplate = (
  template: string,
  value: (key: string) => string,
): string => template.replace(PLACEHOLDER, (_, key: string) => value(key));

/** A public route's address. */
export const routeUrl = (
  scheme: string,
  domain: string,
  route: RouteSpec,
): string => `${scheme}://${route.host}.${domain}${route.path}`;

/** The variable the platform's OPA reads its client secret from. */
export const OPA_SECRET_VARIABLE = 'OPA_CLIENT_SECRET';

/** The platform's OPA's port (its API, `/health`). */
export const OPA_PORT = 8181;

/**
 * The platform's OPA's configuration (CLAUDE.md, Decisions: one shared
 * OPA; `../../../infra/opa/config.yaml` is the local equivalent): Themis's
 * one bundle, with OPA's own token from Pistis (client credentials, the
 * `opa` client; OPA asks for it only over https), its secret from the
 * environment (OPA substitutes `${…}` in its configuration), and the last
 * bundle kept, so a restart without Themis still decides with it.
 */
export function opaConfig(themisUrl: string, pistisIssuer: string): string {
  return JSON.stringify({
    services: {
      themis: {
        url: `${themisUrl}/v1`,
        credentials: {
          oauth2: {
            token_url: `${pistisIssuer}/token`,
            client_id: 'opa',
            client_secret: `\${${OPA_SECRET_VARIABLE}}`,
            scopes: ['platform:read'],
          },
        },
      },
    },
    bundles: {
      aether: {
        service: 'themis',
        resource: 'bundles/aether',
        persist: true,
        polling: { min_delay_seconds: 10, max_delay_seconds: 30 },
      },
    },
    persistence_directory: '/var/opa',
  });
}

/** The arguments the platform's OPA runs with. */
export const opaArgs = (configFile: string): string[] => [
  'run',
  '--server',
  `--addr=0.0.0.0:${OPA_PORT}`,
  '--log-level=info',
  `--config-file=${configFile}`,
];

/** The variables RustFS reads its keys from. */
export const RUSTFS_ACCESS_VARIABLE = 'RUSTFS_ACCESS_KEY';
export const RUSTFS_SECRET_VARIABLE = 'RUSTFS_SECRET_KEY';

/** RustFS's S3 API port. */
export const RUSTFS_PORT = 9000;

/**
 * LiveKit's ports: its API and signalling (behind the route), and the media
 * it carries itself, TCP and one UDP port (single-port mode), which can't go
 * through an HTTP ingress and are published on the host.
 */
export const LIVEKIT_PORT = 7880;
export const LIVEKIT_RTC_TCP_PORT = 7881;
export const LIVEKIT_RTC_UDP_PORT = 7882;

/** The variable LiveKit reads its keys from (`<key>: <secret>`). */
export const LIVEKIT_KEYS_VARIABLE = 'LIVEKIT_KEYS';

/**
 * LiveKit's configuration (`LIVEKIT_CONFIG`; JSON is YAML): its ports, the
 * host's public address found by STUN for media, webhooks signed with the
 * API key, and rooms kept until Synaxis closes them. Single node (no
 * Redis), so no egress yet (CLAUDE.md, open questions).
 */
export function livekitConfig(spec: RoomsSpec, webhookUrl: string): string {
  return JSON.stringify({
    port: LIVEKIT_PORT,
    rtc: {
      tcp_port: LIVEKIT_RTC_TCP_PORT,
      udp_port: LIVEKIT_RTC_UDP_PORT,
      use_external_ip: true,
    },
    webhook: { api_key: spec.apiKey, urls: [webhookUrl] },
    room: { empty_timeout: 3600 },
  });
}

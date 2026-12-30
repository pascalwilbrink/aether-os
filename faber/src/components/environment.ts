import { type Descriptor, pistisClientOf } from '../descriptor.js';
import { clientIdVariable, urlVariable } from '../derived.js';
import {
  clientSecretPaths,
  type PistisClientSpec,
  pistisClientsTemplate,
} from './clients.js';
import {
  ERASURE_LEDGER_SECRET_PATH,
  type EnvVar,
  type PlatformOutputs,
} from './model.js';

/**
 * Krepis's erasure ledger (../../../docs/backups.md, Deletions), for the
 * services that erase: the backup bucket and the ledger's own key, set
 * only when the platform has one, so they deploy without.
 */
export const ERASURE_LEDGER_VARIABLES = [
  'ERASURE_LEDGER_ENDPOINT',
  'ERASURE_LEDGER_BUCKET',
  'ERASURE_LEDGER_PREFIX',
  'ERASURE_LEDGER_REGION',
  'ERASURE_LEDGER_ACCESS_KEY_ID',
  'ERASURE_LEDGER_SECRET_ACCESS_KEY',
] as const;

/**
 * Variables the platform answers, set only for a service that reads them
 * (`faber generate` lists them in the program, from its built schema).
 */
export const PLATFORM_VARIABLES = [
  'PISTIS_ISSUER',
  'OPA_URL',
  'OPENBAO_ADDR',
  'OPENBAO_TOKEN',
  'PISTIS_CLIENTS',
  'S3_ENDPOINT',
  'S3_PUBLIC_ENDPOINT',
  'LIVEKIT_URL',
  ...ERASURE_LEDGER_VARIABLES,
] as const;

export type PlatformVariable = (typeof PLATFORM_VARIABLES)[number];

/** Something the deployment can't give a service yet: preview fails. */
export class NotDeployableError extends Error {}

/** What the target made that the environment refers to. */
export interface ServiceParts {
  /** The secret holding `DATABASE_URL`'s parts (`username`, `password`). */
  databaseSecret?: string;
  /** The secret holding the bus account's `username` and `password`. */
  busSecret?: string;
  /** An app's: the secret holding each `secrets` variable, under its own name. */
  secretsSecret?: string;
  /**
   * A NestJS service's: how it signs in to OpenBao to load its own secrets
   * (`OPENBAO_ROLE` on Kubernetes, `OPENBAO_TOKEN` on Docker).
   */
  openbaoIdentity?: EnvVar[];
  /** A called service's URL: inside the deployment, or an app's public one. */
  serviceUrl: (service: string) => string;
  /** Its own public address (an app's `<APP>_URL`). */
  url?: string;
  /** Pistis's: every client it serves (`PISTIS_CLIENTS`). */
  pistisClients?: readonly PistisClientSpec[];
}

/**
 * A service's environment, derived the way `faber check` validated it
 * (`../derived.ts`): the fixed ones, what the platform answers for the
 * variables it reads, its database, bus, Pistis client and calls, then its
 * `config` and `secrets` (CLAUDE.md, The descriptor). Deterministic order.
 */
export function serviceEnvironment(
  descriptor: Descriptor,
  uses: readonly PlatformVariable[],
  platform: PlatformOutputs,
  parts: ServiceParts,
): EnvVar[] {
  const { service } = descriptor;
  const app = descriptor.kind === 'next-app';
  // An app's and a Python app's secrets come from the target's secret
  // objects: only a NestJS service loads its own (Krepis's loadOwnSecrets).
  const ownSecrets = descriptor.kind === 'nest-service';
  const env: EnvVar[] = [
    { name: 'NODE_ENV', value: 'production' },
    { name: 'PORT', value: String(descriptor.port) },
  ];
  // Krepis's logging and telemetry; apps don't read them.
  if (!app) {
    env.push({ name: 'LOG_FORMAT', value: 'json' });
    if (platform.otlpEndpoint) {
      env.push({
        name: 'OTEL_EXPORTER_OTLP_ENDPOINT',
        value: platform.otlpEndpoint,
      });
    }
  }
  const secret = (name: string): EnvVar => ({
    name,
    from: { secret: required(parts.secretsSecret, 'secrets'), key: name },
  });

  for (const variable of [...uses].sort()) {
    switch (variable) {
      case 'PISTIS_ISSUER':
        env.push({ name: variable, value: platform.pistisIssuer });
        break;
      case 'OPENBAO_ADDR':
        // With its own secrets below, when it signs in.
        if (!needsOpenBao(descriptor, uses)) {
          env.push({ name: variable, value: platform.openbaoAddr });
        }
        break;
      case 'OPENBAO_TOKEN':
        // Its identity gives the token, below.
        break;
      case 'OPA_URL':
        if (!platform.opaUrl) {
          throw new NotDeployableError(
            `${service} reads OPA_URL, but the platform runs no OPA yet: it needs OpenBao bootstrapped (its client secret) and TLS (aether:tlsEmail or aether:tlsIssuer: its token URL must be https), then the platform deployed again`,
          );
        }
        env.push({ name: variable, value: platform.opaUrl });
        break;
      case 'S3_ENDPOINT':
      case 'S3_PUBLIC_ENDPOINT':
        if (!platform.storage) {
          throw new NotDeployableError(
            `${service} reads ${variable}, but the platform runs no storage yet: bootstrap OpenBao (its keys), then deploy the platform again`,
          );
        }
        env.push({
          name: variable,
          value:
            variable === 'S3_ENDPOINT'
              ? platform.storage.endpoint
              : platform.storage.publicEndpoint,
        });
        break;
      case 'LIVEKIT_URL':
        // Optional for everyone who reads it (Synaxis, Echo): left out while
        // the platform runs no rooms, so they deploy without them.
        if (platform.rooms) {
          env.push({ name: variable, value: platform.rooms.url });
        }
        break;
      case 'ERASURE_LEDGER_ENDPOINT':
      case 'ERASURE_LEDGER_BUCKET':
      case 'ERASURE_LEDGER_PREFIX':
      case 'ERASURE_LEDGER_REGION':
      case 'ERASURE_LEDGER_ACCESS_KEY_ID': {
        // Its secret key is loaded with the service's own secrets, below.
        const ledger = platform.erasureLedger;
        if (ledger) {
          env.push({
            name: variable,
            value: {
              ERASURE_LEDGER_ENDPOINT: ledger.endpoint,
              ERASURE_LEDGER_BUCKET: ledger.bucket,
              ERASURE_LEDGER_PREFIX: ledger.prefix,
              ERASURE_LEDGER_REGION: ledger.region,
              ERASURE_LEDGER_ACCESS_KEY_ID: ledger.accessKeyId,
            }[variable],
          });
        }
        break;
      }
      case 'ERASURE_LEDGER_SECRET_ACCESS_KEY':
        break;
      case 'PISTIS_CLIENTS':
        if (!parts.pistisClients) {
          throw new Error(
            `${service} reads PISTIS_CLIENTS, but its program lists no clients (faber generate ${service})`,
          );
        }
        // Its placeholders are filled when Pistis starts, from the client
        // secrets it loads (OPENBAO_TEMPLATES).
        env.push({
          name: variable,
          value: pistisClientsTemplate(
            parts.pistisClients,
            platform.scheme,
            platform.domain,
          ),
        });
        break;
    }
  }

  if (descriptor.database) {
    env.push({
      name: 'DATABASE_URL',
      template: `postgres://{username}:{password}@${platform.postgresHost}:5432/${descriptor.database}`,
      secret: required(parts.databaseSecret, 'database'),
    });
  }
  if (descriptor.bus) {
    env.push({
      name: 'RABBITMQ_URL',
      template: `amqp://{username}:{password}@${platform.rabbitmqHost}:5672`,
      secret: required(parts.busSecret, 'bus'),
    });
  }
  const client = pistisClientOf(descriptor);
  if (client) {
    env.push({ name: clientIdVariable(descriptor), value: client.id });
  }
  if (app) {
    env.push({
      name: urlVariable(service),
      value: required(parts.url, 'route'),
    });
  }
  for (const called of [...descriptor.calls].sort()) {
    env.push({ name: urlVariable(called), value: parts.serviceUrl(called) });
  }
  for (const [name, value] of sortedEntries(descriptor.config)) {
    env.push({ name, value });
  }
  if (!ownSecrets) {
    for (const [name] of sortedEntries(descriptor.secrets)) {
      env.push(secret(name));
    }
    return env;
  }

  // A NestJS service loads its own secrets from OpenBao when it starts
  // (Krepis's loadOwnSecrets): paths here, never values.
  if (needsOpenBao(descriptor, uses)) {
    if (!platform.openbaoBootstrapped) {
      throw new NotDeployableError(
        `${service} loads secrets from OpenBao: bootstrap OpenBao first (deploy/platform/BOOTSTRAP.md)`,
      );
    }
    env.push({ name: 'OPENBAO_ADDR', value: platform.openbaoAddr });
    const paths = ownSecretPaths(
      descriptor,
      uses,
      parts.pistisClients,
      Boolean(platform.erasureLedger),
    );
    if (Object.keys(paths).length) {
      env.push({
        name: 'OPENBAO_SECRETS',
        value: Object.entries(paths)
          .map(([name, path]) => `${name}=${path}`)
          .join(','),
      });
    }
    if (uses.includes('PISTIS_CLIENTS')) {
      env.push({ name: 'OPENBAO_TEMPLATES', value: 'PISTIS_CLIENTS' });
    }
    env.push(...required(parts.openbaoIdentity, 'OpenBao identity'));
  }
  return env;
}

/**
 * Whether a NestJS service signs in to OpenBao: it has secrets, or reads
 * OpenBao itself (`OPENBAO_TOKEN`, tenants' secrets through Krepis's
 * `SecretStore`).
 */
export function needsOpenBao(
  descriptor: Descriptor,
  uses: readonly PlatformVariable[],
): boolean {
  return (
    descriptor.kind === 'nest-service' &&
    (Object.keys(descriptor.secrets).length > 0 ||
      uses.includes('OPENBAO_TOKEN') ||
      uses.includes('PISTIS_CLIENTS'))
  );
}

/**
 * The secrets a NestJS service loads from OpenBao when it starts, by
 * variable: its `secrets`, Pistis's every client's (the placeholders in
 * PISTIS_CLIENTS), and the erasure ledger's key when the platform has a
 * ledger and the service reads it. Sorted.
 */
export function ownSecretPaths(
  descriptor: Descriptor,
  uses: readonly PlatformVariable[],
  pistisClients: readonly PistisClientSpec[] = [],
  erasureLedger = false,
): Record<string, string> {
  const paths: Record<string, string> = { ...descriptor.secrets };
  if (uses.includes('PISTIS_CLIENTS')) {
    Object.assign(paths, clientSecretPaths(pistisClients));
  }
  if (erasureLedger && uses.includes('ERASURE_LEDGER_SECRET_ACCESS_KEY')) {
    paths.ERASURE_LEDGER_SECRET_ACCESS_KEY = ERASURE_LEDGER_SECRET_PATH;
  }
  return Object.fromEntries(sortedEntries(paths));
}

/**
 * Where a NestJS service's own OpenBao token is kept on the Docker target
 * (no pod identity there): Pulumi reads it and gives it to the service.
 */
export const openbaoTokenPath = (service: string): string =>
  `platform/services/${service}/openbao-token`;

function required<T>(value: T | undefined, part: string): T {
  if (!value) {
    throw new Error(`The target made no ${part} for it`);
  }
  return value;
}

function sortedEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
}

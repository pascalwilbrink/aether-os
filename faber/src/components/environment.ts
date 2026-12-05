import { type Descriptor, pistisClientOf } from '../descriptor.js';
import { clientIdVariable, urlVariable } from '../derived.js';
import {
  clientSecretPaths,
  type PistisClientSpec,
  pistisClientsTemplate,
} from './clients.js';
import type { EnvVar, PlatformOutputs } from './model.js';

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
  /** The secret holding each `secrets` variable, under its own name. */
  secretsSecret?: string;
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
        env.push({ name: variable, value: platform.openbaoAddr });
        break;
      case 'OPENBAO_TOKEN':
        // Open question 1: a token for the service's own policy, read like
        // its other secrets until it logs in with Kubernetes auth.
        if (!parts.secretsSecret) {
          throw new NotDeployableError(
            `${service} reads OPENBAO_TOKEN, which comes from OpenBao (platform/services/${service}/openbao-token): bootstrap OpenBao first (deploy/platform/BOOTSTRAP.md)`,
          );
        }
        env.push(secret(variable));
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
      case 'PISTIS_CLIENTS':
        if (!parts.pistisClients) {
          throw new Error(
            `${service} reads PISTIS_CLIENTS, but its program lists no clients (faber generate ${service})`,
          );
        }
        env.push({
          name: variable,
          template: pistisClientsTemplate(
            parts.pistisClients,
            platform.scheme,
            platform.domain,
          ),
          secret: required(parts.secretsSecret, 'secrets'),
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
  for (const [name] of sortedEntries(descriptor.secrets)) {
    env.push(secret(name));
  }
  return env;
}

/** The OpenBao paths a service's secret object is filled from. */
export function secretPaths(
  descriptor: Descriptor,
  uses: readonly PlatformVariable[],
  pistisClients: readonly PistisClientSpec[] = [],
): Record<string, string> {
  const paths: Record<string, string> = { ...descriptor.secrets };
  if (uses.includes('OPENBAO_TOKEN')) {
    paths.OPENBAO_TOKEN = openbaoTokenPath(descriptor.service);
  }
  // Pistis: every service client's secret, a placeholder in PISTIS_CLIENTS.
  if (uses.includes('PISTIS_CLIENTS')) {
    Object.assign(paths, clientSecretPaths(pistisClients));
  }
  return Object.fromEntries(sortedEntries(paths));
}

/** Where a service's own OpenBao token is kept (open question 1). */
export const openbaoTokenPath = (service: string): string =>
  `platform/services/${service}/openbao-token`;

function required(value: string | undefined, part: string): string {
  if (!value) {
    throw new Error(`The target made no ${part} for it`);
  }
  return value;
}

function sortedEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
}

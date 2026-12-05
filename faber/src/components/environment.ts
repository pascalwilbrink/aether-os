import type { Descriptor } from '../descriptor.js';
import { urlVariable } from '../derived.js';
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
  /** A called service's URL inside the deployment. */
  serviceUrl: (service: string) => string;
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
  const env: EnvVar[] = [
    { name: 'NODE_ENV', value: 'production' },
    { name: 'PORT', value: String(descriptor.port) },
    { name: 'LOG_FORMAT', value: 'json' },
  ];
  if (platform.otlpEndpoint) {
    env.push({
      name: 'OTEL_EXPORTER_OTLP_ENDPOINT',
      value: platform.otlpEndpoint,
    });
  }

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
        env.push({
          name: variable,
          from: { secret: parts.secretsSecret, key: variable },
        });
        break;
      case 'OPA_URL':
        if (!platform.opaUrl) {
          throw new NotDeployableError(
            `${service} reads OPA_URL, but the platform has no shared OPA yet (faber/CLAUDE.md, Roadmap step 4)`,
          );
        }
        env.push({ name: variable, value: platform.opaUrl });
        break;
      case 'PISTIS_CLIENTS':
        throw new NotDeployableError(
          `${service} reads PISTIS_CLIENTS, which the platform doesn't write yet (faber/CLAUDE.md, Roadmap step 4)`,
        );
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
  if (descriptor.pistisClient) {
    env.push({ name: 'PISTIS_CLIENT_ID', value: descriptor.pistisClient });
  }
  for (const called of [...descriptor.calls].sort()) {
    env.push({ name: urlVariable(called), value: parts.serviceUrl(called) });
  }
  for (const [name, value] of sortedEntries(descriptor.config)) {
    env.push({ name, value });
  }
  for (const [name] of sortedEntries(descriptor.secrets)) {
    env.push({
      name,
      from: { secret: required(parts.secretsSecret, 'secrets'), key: name },
    });
  }
  return env;
}

/** The OpenBao paths a service's secret object is filled from. */
export function secretPaths(
  descriptor: Descriptor,
  uses: readonly PlatformVariable[],
): Record<string, string> {
  const paths: Record<string, string> = { ...descriptor.secrets };
  if (uses.includes('OPENBAO_TOKEN')) {
    paths.OPENBAO_TOKEN = openbaoTokenPath(descriptor.service);
  }
  return Object.fromEntries(sortedEntries(paths));
}

/** Where a service's own OpenBao token is kept (open question 1). */
export const openbaoTokenPath = (service: string): string =>
  `platform/services/${service}/openbao-token`;

function required(value: string | undefined, part: string): string {
  if (!value) {
    throw new Error(`The target made no ${part} secret`);
  }
  return value;
}

function sortedEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
}

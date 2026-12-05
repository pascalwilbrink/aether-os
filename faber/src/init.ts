import { type Descriptor, pistisClientOf } from './descriptor.js';
import {
  DEVELOPMENT_ONLY,
  derivedVariables,
  looksSecret,
  suggestedSecretPath,
  urlVariable,
} from './derived.js';
import type { ServiceEnvironment } from './environment.js';
import type { Prompts } from './prompts.js';
import type { Workspace, WorkspacePackage } from './workspace.js';

/** A first descriptor, and what the person editing it should know. */
export interface InitResult {
  descriptor: Descriptor;
  notes: string[];
}

/** What a deployment starts with before a person sizes it. */
const DEFAULT_REPLICAS = { min: 2, max: 4 };
const DEFAULT_RESOURCES = { cpu: '250m', memory: '512Mi' };

/**
 * A service's first descriptor, from the repository (CLAUDE.md, What
 * `faber init` infers): the port from its `PORT` default, `database` from a
 * `migration:run` script, `bus` from `RABBITMQ_URL`, `pistisClient` from
 * `PISTIS_CLIENT_ID`'s default, `calls` from its `<SERVICE>_URL` variables,
 * secret-looking variables under `secrets` with a suggested path. What it
 * can't infer (a public route, a required variable's value) it asks.
 */
export async function initDescriptor(
  workspace: Workspace,
  pkg: WorkspacePackage,
  environment: ServiceEnvironment,
  prompts: Prompts,
): Promise<InitResult> {
  const service = pkg.name;
  const byName = new Map(environment.variables.map((v) => [v.name, v]));
  const defaultOf = (name: string) => byName.get(name)?.defaultValue;

  const defaultPort = defaultOf('PORT');
  const port =
    typeof defaultPort === 'number'
      ? defaultPort
      : Number(await prompts.text(`Which port does ${service} listen on?`));

  // Services and apps (an app's URL is its public address: a link).
  const services = new Set(
    workspace.packages
      .filter((entry) => entry.kind !== 'other')
      .map((entry) => entry.name),
  );
  const calls = [...services]
    .filter((other) => other !== service && byName.has(urlVariable(other)))
    .sort();

  const clientId = defaultOf('PISTIS_CLIENT_ID');
  const host = (
    await prompts.text(
      `${service}'s public host under the stack's domain (empty for an internal service)`,
      '',
    )
  ).trim();

  const descriptor: Descriptor = {
    service,
    kind: 'nest-service',
    port,
    image: `aether-os/${service}`,
    replicas: { ...DEFAULT_REPLICAS },
    resources: { ...DEFAULT_RESOURCES },
    database: pkg.scripts['migration:run'] ? service : undefined,
    bus: byName.has('RABBITMQ_URL'),
    pistisClient:
      byName.has('PISTIS_CLIENT_ID') && typeof clientId === 'string'
        ? clientId
        : undefined,
    calls,
    route: host ? { host, path: '/' } : undefined,
    config: {},
    secrets: {},
  };

  const derived = new Set(derivedVariables(descriptor).map((v) => v.name));
  const optionalUnset: string[] = [];
  const localDefaults: string[] = [];
  for (const variable of environment.variables) {
    if (derived.has(variable.name) || DEVELOPMENT_ONLY.has(variable.name)) {
      continue;
    }
    // A default can't be a secret, whatever the name says.
    if (looksSecret(variable.name) && variable.defaultValue === undefined) {
      descriptor.secrets[variable.name] = suggestedSecretPath(
        service,
        variable.name,
        pistisClientOf(descriptor)?.id,
      );
    } else if (variable.required) {
      descriptor.config[variable.name] = await prompts.text(
        `${service} needs ${variable.name}: its value`,
      );
    } else if (variable.defaultValue === undefined) {
      optionalUnset.push(variable.name);
    } else if (pointsLocally(variable.defaultValue)) {
      localDefaults.push(
        `${variable.name} (${JSON.stringify(variable.defaultValue)})`,
      );
    }
  }

  const notes: string[] = [];
  if (optionalUnset.length) {
    notes.push(
      `Optional, not set (add to config or secrets to set): ${optionalUnset.join(', ')}.`,
    );
  }
  if (localDefaults.length) {
    notes.push(
      `Defaults to a local address (set in config for a deployment): ${localDefaults.join(', ')}.`,
    );
  }
  return { descriptor, notes };
}

/** A default that only makes sense on a developer's machine. */
export const pointsLocally = (value: unknown): boolean =>
  typeof value === 'string' && /\b(localhost|127\.0\.0\.1)\b/.test(value);

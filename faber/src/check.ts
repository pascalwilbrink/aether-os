import type { Descriptor } from './descriptor.js';
import {
  clientIdVariable,
  DEVELOPMENT_ONLY,
  derivedVariables,
  looksSecret,
  urlVariable,
} from './derived.js';
import type { ServiceEnvironment } from './environment.js';
import { pointsLocally } from './init.js';

/** What `faber check` found about one service. */
export interface CheckResult {
  service: string;
  /** Problems: `faber check` fails. */
  errors: string[];
  /** Worth a look, but deployable. */
  warnings: string[];
}

/**
 * Checks a descriptor against its service (CLAUDE.md, What `faber check`
 * verifies): the names in `config` and `secrets` are the service's
 * variables, none set twice or also derived; `database`, `bus`,
 * `pistisClient` and `calls` match what the service reads; every call is a
 * service with a descriptor; and the service's own schema accepts the
 * environment the deployment would give it (derived values as samples,
 * `config` as written; secrets only need to be present), so a missing
 * required variable or an invalid value fails here rather than at startup.
 */
export function checkDescriptor(
  dirName: string,
  descriptor: Descriptor,
  environment: ServiceEnvironment,
  described: ReadonlySet<string>,
): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { service } = descriptor;
  const known = new Map(environment.variables.map((v) => [v.name, v]));
  const derived = derivedVariables(descriptor);
  const derivedNames = new Map(derived.map((v) => [v.name, v]));

  if (service !== dirName) {
    errors.push(`service is ${service}, but its directory is ${dirName}`);
  }
  const clientId = clientIdVariable(descriptor);
  // Variables a descriptor field derives, checked as that field.
  const perField = new Set(['DATABASE_URL', 'RABBITMQ_URL', clientId]);
  if (descriptor.kind === 'next-app') {
    perField.add(urlVariable(service)); // its own address: its route
    // An app (Iris, Atlas): no database or bus, a public route, a public
    // client, and its hand-written Dockerfile (faber image leaves it).
    if (!descriptor.route) {
      errors.push('route: an app needs a public route');
    }
    if (descriptor.build) {
      errors.push(
        'build: an app’s Dockerfile is written by hand, not by faber image',
      );
    }
    if (typeof descriptor.pistisClient === 'object') {
      errors.push(
        'pistisClient: an app’s client is public, with no permissions or token exchange: give its id only',
      );
    }
  }
  if (descriptor.kind === 'python-app') {
    // A Python app (Echo): its Dockerfile written by hand (uv), its
    // secrets from the target's secret objects (it doesn't load its own).
    if (descriptor.build) {
      errors.push(
        'build: a Python app’s Dockerfile is written by hand, not by faber image',
      );
    }
  }

  for (const [section, names] of [
    ['config', Object.keys(descriptor.config)],
    ['secrets', Object.keys(descriptor.secrets)],
  ] as const) {
    for (const name of names) {
      if (!known.has(name)) {
        errors.push(`${section}.${name}: ${service} doesn't read ${name}`);
      }
      const from = derivedNames.get(name);
      if (from) {
        errors.push(
          `${section}.${name}: the deployment sets it (${from.source}); remove it`,
        );
      }
    }
  }
  for (const name of Object.keys(descriptor.config)) {
    if (name in descriptor.secrets) {
      errors.push(`${name} is in both config and secrets`);
    }
    if (looksSecret(name)) {
      errors.push(
        `config.${name}: looks like a secret; put its OpenBao path under secrets`,
      );
    }
  }
  for (const name of [
    ...Object.keys(descriptor.config),
    ...Object.keys(descriptor.secrets),
  ]) {
    if (DEVELOPMENT_ONLY.has(name)) {
      errors.push(`${name} is for tests and offline development only`);
    }
  }

  const needs = (name: string, field: string, value: unknown) => {
    if (known.has(name) && !value) {
      errors.push(`${service} reads ${name}: set ${field}`);
    }
    if (!known.has(name) && value) {
      errors.push(`${field}: ${service} doesn't read ${name}`);
    }
  };
  needs('DATABASE_URL', 'database', descriptor.database);
  needs('RABBITMQ_URL', 'bus', descriptor.bus);
  needs(clientId, 'pistisClient', descriptor.pistisClient);

  for (const called of descriptor.calls) {
    if (called === service) {
      errors.push(`calls: ${service} calls itself`);
    } else if (!described.has(called)) {
      errors.push(`calls: ${called} has no descriptor (faber init ${called})`);
    }
    if (!known.has(urlVariable(called))) {
      errors.push(`calls: ${service} doesn't read ${urlVariable(called)}`);
    }
  }

  // The environment as deployed, parsed by the service's own schema.
  const env: Record<string, string> = { ...descriptor.config };
  const opaque = new Set(Object.keys(descriptor.secrets));
  for (const variable of derived) {
    if (known.has(variable.name)) {
      env[variable.name] = variable.sample ?? 'from-the-platform';
      if (variable.sample === null) {
        opaque.add(variable.name);
      }
    }
  }
  for (const name of Object.keys(descriptor.secrets)) {
    env[name] = 'from-openbao';
  }
  for (const issue of environment.validate(env)) {
    if (issue.variable && opaque.has(issue.variable)) {
      continue; // present; its real value comes at deploy time
    }
    const sample = issue.variable && derivedNames.get(issue.variable);
    if (sample) {
      errors.push(
        `${issue.variable}: refuses what the deployment derives (${sample.source}): ${issue.message}`,
      );
    } else if (issue.variable && !(issue.variable in env)) {
      const called = [...described].find(
        (other) => urlVariable(other) === issue.variable,
      );
      if (perField.has(issue.variable)) {
        continue; // reported above, as the field to set
      } else if (called) {
        errors.push(
          `${issue.variable}: ${issue.message} (add ${called} to calls)`,
        );
      } else {
        errors.push(
          `${issue.variable}: ${issue.message} (set it in config or secrets)`,
        );
      }
    } else {
      errors.push(`${issue.variable ?? 'environment'}: ${issue.message}`);
    }
  }

  for (const variable of environment.variables) {
    if (!(variable.name in env) && pointsLocally(variable.defaultValue)) {
      warnings.push(
        `${variable.name} defaults to ${JSON.stringify(variable.defaultValue)}; set it in config for a deployment`,
      );
    }
  }

  return { service, errors, warnings };
}

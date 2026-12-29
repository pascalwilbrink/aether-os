import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where a NestJS service's built environment schema is (`zEnv`). */
export const ENV_MODULE = 'dist/libs/core/src/config/env.js';

/** One variable of a service's validated environment. */
export interface Variable {
  name: string;
  /** Startup fails without it. */
  required: boolean;
  /** Its default, as the service parses it; undefined when it has none. */
  defaultValue?: unknown;
}

/** An issue the whole schema reports for an environment. */
export interface EnvironmentIssue {
  /** The variable it's about; undefined for one about the whole environment. */
  variable?: string;
  message: string;
}

/** A service's environment (`zEnv` in `libs/core/src/config/env.ts`). */
export interface ServiceEnvironment {
  variables: Variable[];
  /** Parses an environment the way the service does at startup. */
  validate(env: Record<string, string>): EnvironmentIssue[];
}

export class EnvironmentError extends Error {}

/** The parts of a Zod 4 schema Faber uses (the service's own Zod, any copy). */
interface ZodLike {
  safeParse(value: unknown): {
    success: boolean;
    data?: unknown;
    error?: { issues: { path: PropertyKey[]; message: string }[] };
  };
  shape?: Record<string, ZodLike>;
  _zod?: { def?: { in?: ZodLike; schema?: ZodLike; innerType?: ZodLike } };
}

/**
 * Reads a NestJS service's environment from its build: Faber imports
 * `zEnv` from `dist/libs/core/src/config/env.js`, so what it knows is
 * exactly what the service validates. A variable is required when the
 * service refuses to start without it, defaulted when it parses to a value
 * without one. The service must be built first.
 */
export async function readEnvironment(
  service: string,
  dir: string,
): Promise<ServiceEnvironment> {
  const file = join(dir, ENV_MODULE);
  if (!existsSync(file)) {
    throw new EnvironmentError(
      `${service} isn't built: Faber reads its environment from ${ENV_MODULE} (pnpm --filter ${service} build)`,
    );
  }
  const module = (await import(pathToFileURL(file).href)) as {
    zEnv?: ZodLike;
  };
  if (!module.zEnv) {
    throw new EnvironmentError(`${file} exports no zEnv`);
  }
  return environmentOf(module.zEnv);
}

/** The variables and validation of an environment schema. */
export function environmentOf(schema: ZodLike): ServiceEnvironment {
  const shape = shapeOf(schema);
  const variables = Object.entries(shape)
    .map(([name, field]): Variable => {
      const absent = field.safeParse(undefined);
      return absent.success
        ? { name, required: false, defaultValue: absent.data }
        : { name, required: true };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    variables,
    validate(env) {
      const result = schema.safeParse(env);
      return (result.error?.issues ?? []).map((issue) => ({
        variable: typeof issue.path[0] === 'string' ? issue.path[0] : undefined,
        message: issue.message,
      }));
    },
  };
}

/** The object inside refinements and pipes (`z.object(…).superRefine(…)`). */
function shapeOf(schema: ZodLike): Record<string, ZodLike> {
  for (let current: ZodLike | undefined = schema; current;) {
    if (current.shape) {
      return current.shape;
    }
    const def: NonNullable<ZodLike['_zod']>['def'] = current._zod?.def;
    current = def?.in ?? def?.schema ?? def?.innerType;
  }
  throw new EnvironmentError('zEnv is not an object schema');
}

/** Where an app (`next-app`) lists the variables it reads. */
export const APP_ENV_EXAMPLE = '.env.example';

/**
 * An app's environment: Next.js apps read theirs at request time, with no
 * schema to import, so Faber takes what the app's `.env.example` lists.
 * A variable set there is needed in production; one commented out
 * (`# NAME=`) is optional. Faber knows no defaults: the example's values
 * are for local development.
 */
export async function readAppEnvironment(
  service: string,
  dir: string,
): Promise<ServiceEnvironment> {
  const file = join(dir, APP_ENV_EXAMPLE);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new EnvironmentError(
        `${service} has no ${APP_ENV_EXAMPLE}: Faber reads an app's variables from it`,
      );
    }
    throw error;
  }
  return appEnvironmentOf(text);
}

/** The variables an `.env.example` lists, and a check that the needed ones are set. */
export function appEnvironmentOf(text: string): ServiceEnvironment {
  const variables = new Map<string, Variable>();
  for (const line of text.split('\n')) {
    const match = /^(#\s*)?([A-Z][A-Z0-9_]*)=/.exec(line.trim());
    if (match) {
      const required = !match[1] || variables.get(match[2])?.required === true;
      variables.set(match[2], { name: match[2], required });
    }
  }
  const sorted = [...variables.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return {
    variables: sorted,
    validate: (env) =>
      sorted
        .filter((variable) => variable.required && !env[variable.name])
        .map((variable) => ({
          variable: variable.name,
          message: `is needed in production (${APP_ENV_EXAMPLE} sets it)`,
        })),
  };
}

/** Where a Python app (`python-app`, Echo) describes the variables it reads. */
export const PYTHON_ENV_SCHEMA = 'config/env.schema.json';

/** The parts of a JSON Schema property Faber checks. */
interface JsonProperty {
  type?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  default?: unknown;
}

/**
 * A Python app's environment: no Zod to import, so Faber reads the JSON
 * Schema it keeps beside its settings (`config/env.schema.json`, the one
 * `pnpm env:sync` reads too): a variable listed in `required` is needed,
 * the others are optional or have a default. Values are checked for their
 * type, format (`uri`), bounds and length.
 */
export async function readPythonEnvironment(
  service: string,
  dir: string,
): Promise<ServiceEnvironment> {
  let text: string;
  try {
    text = await readFile(join(dir, PYTHON_ENV_SCHEMA), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new EnvironmentError(
        `${service} has no ${PYTHON_ENV_SCHEMA}: Faber reads a Python app's variables from it`,
      );
    }
    throw error;
  }
  return pythonEnvironmentOf(
    JSON.parse(text) as {
      properties?: Record<string, JsonProperty>;
      required?: string[];
    },
  );
}

/** The variables a JSON Schema lists, and a check of an environment against it. */
export function pythonEnvironmentOf(schema: {
  properties?: Record<string, JsonProperty>;
  required?: string[];
}): ServiceEnvironment {
  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const variables = Object.entries(properties)
    .map(([name, property]) => ({
      name,
      required: required.has(name),
      defaultValue: property.default,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    variables,
    validate: (env) => {
      const issues: EnvironmentIssue[] = [];
      for (const { name, required: needed } of variables) {
        const value = env[name];
        if (value === undefined) {
          if (needed) issues.push({ variable: name, message: 'is required' });
          continue;
        }
        const problem = propertyProblem(properties[name], value);
        if (problem) issues.push({ variable: name, message: problem });
      }
      return issues;
    },
  };
}

function propertyProblem(
  property: JsonProperty,
  value: string,
): string | undefined {
  if (property.type === 'integer' || property.type === 'number') {
    const number = Number(value);
    if (
      value.trim() === '' ||
      Number.isNaN(number) ||
      (property.type === 'integer' && !Number.isInteger(number))
    ) {
      return `must be ${property.type === 'integer' ? 'an integer' : 'a number'}`;
    }
    if (property.minimum !== undefined && number < property.minimum) {
      return `must be at least ${property.minimum}`;
    }
    if (property.maximum !== undefined && number > property.maximum) {
      return `must be at most ${property.maximum}`;
    }
    return undefined;
  }
  if (property.minLength !== undefined && value.length < property.minLength) {
    return `must be at least ${property.minLength} characters`;
  }
  if (property.format === 'uri' && !URL.canParse(value)) {
    return 'must be a URL';
  }
  return undefined;
}

/** A described service's or app's environment, by its kind. */
export function readKindEnvironment(
  kind: 'nest-service' | 'next-app' | 'python-app',
  service: string,
  dir: string,
): Promise<ServiceEnvironment> {
  return kind === 'next-app'
    ? readAppEnvironment(service, dir)
    : kind === 'python-app'
      ? readPythonEnvironment(service, dir)
      : readEnvironment(service, dir);
}

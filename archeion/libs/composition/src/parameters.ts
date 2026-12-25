import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';

import type { PackageProblem } from '@archeion/packages';

const MAX_VALIDATORS = 200;
const validators = new Map<string, ValidateFunction>();

/** A package's parameter schema compiled once (by the package's checksum), defaults filled in. */
function validator(sha256: string, schema: Record<string, unknown>) {
  let validate = validators.get(sha256);
  if (validate) {
    // Most recently used last.
    validators.delete(sha256);
  } else {
    validate = new Ajv2020({
      strict: true,
      allErrors: true,
      useDefaults: true,
    }).compile(schema);
    if (validators.size >= MAX_VALIDATORS) {
      validators.delete(validators.keys().next().value as string);
    }
  }
  validators.set(sha256, validate);
  return validate;
}

/**
 * Parameters checked against a package's schema, its defaults filled in (on
 * a copy). Problems name the node and where in its parameters (`app.lead:/model`).
 */
export function checkParameters(
  origin: string,
  sha256: string,
  schema: Record<string, unknown>,
  parameters: Record<string, unknown>,
): { parameters: Record<string, unknown>; problems: PackageProblem[] } {
  const copy = structuredClone(parameters);
  const validate = validator(sha256, schema);
  if (validate(copy)) return { parameters: copy, problems: [] };
  const problems = (validate.errors ?? []).map((error) => {
    const at =
      error.keyword === 'required'
        ? `${error.instancePath}/${String((error.params as { missingProperty: string }).missingProperty)}`
        : error.keyword === 'additionalProperties'
          ? `${error.instancePath}/${String((error.params as { additionalProperty: string }).additionalProperty)}`
          : error.instancePath || '/';
    const message =
      error.keyword === 'required'
        ? 'is required'
        : error.keyword === 'additionalProperties'
          ? "isn't a parameter"
          : (error.message ?? 'is invalid');
    return {
      path: origin === '' ? at : `${origin}:${at}`,
      message: `${at} ${message}.`,
    };
  });
  return { parameters: copy, problems };
}

const SINGLE = /^\{\{\s*([A-Za-z_$][\w$-]*(?:\.[A-Za-z_$][\w$-]*)*)\s*\}\}$/;

/** `{{name}}` alone (keeps the parameter's type): the path it names, or null. */
export function singleExpression(value: string): string[] | null {
  const match = SINGLE.exec(value);
  if (!match) return null;
  const path = match[1].split('.');
  // Helpers with no arguments aren't names (`{{this}}` neither).
  if (path[0] === 'this') return null;
  return path;
}

/** The value at a dotted path in the kit's parameters, or undefined. */
export function lookup(
  parameters: Record<string, unknown>,
  path: string[],
): unknown {
  let at: unknown = parameters;
  for (const segment of path) {
    if (typeof at !== 'object' || at === null || !Object.hasOwn(at, segment)) {
      return undefined;
    }
    at = (at as Record<string, unknown>)[segment];
  }
  return at;
}

/** Keys sorted at every level, for checksums that don't depend on the order things were written in. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

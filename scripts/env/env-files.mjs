// Reading the root .env and working out each package's .env from it, by its
// schema (scripts/env/README.md). Pure: sync.mjs does the files.

/**
 * A dotenv file's variables, in order: `NAME=value` lines (`export ` allowed),
 * comments and blank lines skipped. `raw` is the value as written (kept when
 * writing a package's file), `value` without its quotes. No inline comments:
 * a `#` after the `=` is part of the value.
 */
export function parseDotenv(text) {
  const variables = new Map();
  const problems = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(
      trimmed,
    );
    if (!match) {
      problems.push(`line ${index + 1}: not NAME=value`);
      return;
    }
    const [, name, rest] = match;
    const raw = rest.trim();
    const quoted = /^(['"])(.*)\1$/.exec(raw);
    if (variables.has(name)) {
      problems.push(`line ${index + 1}: ${name} is set twice`);
    }
    variables.set(name, { raw, value: quoted ? quoted[2] : raw });
  });
  return { variables, problems };
}

/** `IRIS__IRIS_URL` → `{ prefix: 'IRIS', name: 'IRIS_URL' }`; null for a shared one. */
export function splitScoped(key) {
  const at = key.indexOf('__');
  if (at <= 0) return null;
  return { prefix: key.slice(0, at), name: key.slice(at + 2) };
}

/**
 * One package's variables from the root's: for each variable its schema
 * declares, `<PREFIX>__<NAME>` if the root sets it, else `<NAME>`; a
 * variable the root sets neither way is left out (its default applies).
 * Every problem: a required variable missing, a value its schema refuses,
 * and a `<PREFIX>__<NAME>` its schema doesn't declare (a typo).
 */
export function resolvePackage(pkg, schema, root) {
  const values = [];
  const problems = [];
  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  for (const [name, property] of Object.entries(properties)) {
    const scopedKey = `${pkg.prefix}__${name}`;
    const from = root.has(scopedKey) ? scopedKey : root.has(name) ? name : null;
    if (from === null) {
      if (required.has(name)) {
        problems.push(
          `${name} is required: set ${name} or ${scopedKey} in the root .env`,
        );
      }
      continue;
    }
    const { raw, value } = root.get(from);
    const problem = valueProblem(property, value);
    if (problem) problems.push(`${from}=${raw}: ${problem}`);
    values.push({ name, raw, from });
  }
  for (const key of root.keys()) {
    const scoped = splitScoped(key);
    if (scoped?.prefix === pkg.prefix && !(scoped.name in properties)) {
      problems.push(`${key}: ${pkg.dir} has no variable ${scoped.name}`);
    }
  }
  return { values, problems };
}

/**
 * Root variables nothing reads: a shared one no package declares, or a
 * `<PREFIX>__…` for no package.
 */
export function unusedProblems(packages, schemas, root) {
  const prefixes = new Set(packages.map((pkg) => pkg.prefix));
  const declared = new Set(
    schemas.flatMap((schema) => Object.keys(schema.properties ?? {})),
  );
  const problems = [];
  for (const key of root.keys()) {
    const scoped = splitScoped(key);
    if (scoped && !prefixes.has(scoped.prefix)) {
      problems.push(
        `${key}: no package has the prefix ${scoped.prefix} (${[...prefixes].join(', ')})`,
      );
    } else if (!scoped && !declared.has(key)) {
      problems.push(`${key}: no package reads it`);
    }
  }
  return problems;
}

/**
 * Why a value doesn't fit its JSON schema, or null. Environment values are
 * strings, so numbers and booleans are checked as the services coerce them;
 * the subset Zod's toJSONSchema writes: type, enum, const, anyOf / oneOf,
 * minimum and maximum (exclusive too), minLength, maxLength, pattern and
 * format uri.
 */
export function valueProblem(property, value) {
  if (!property || typeof property !== 'object') return null;
  const alternatives = property.anyOf ?? property.oneOf;
  if (alternatives) {
    const problems = alternatives.map((branch) => valueProblem(branch, value));
    if (problems.some((problem) => problem === null)) return null;
    return problems.join('; or ');
  }
  if ('const' in property && String(property.const) !== value) {
    return `must be ${property.const}`;
  }
  if (property.enum && !property.enum.map(String).includes(value)) {
    return `must be one of ${property.enum.join(', ')}`;
  }
  const types = [property.type ?? []].flat();
  if (types.length > 0 && !types.some((type) => fitsType(type, value))) {
    return `must be ${types.join(' or ')}`;
  }
  if (types.includes('integer') || types.includes('number')) {
    const number = Number(value);
    if (property.minimum !== undefined && number < property.minimum) {
      return `must be at least ${property.minimum}`;
    }
    if (
      property.exclusiveMinimum !== undefined &&
      number <= property.exclusiveMinimum
    ) {
      return `must be more than ${property.exclusiveMinimum}`;
    }
    if (property.maximum !== undefined && number > property.maximum) {
      return `must be at most ${property.maximum}`;
    }
    if (
      property.exclusiveMaximum !== undefined &&
      number >= property.exclusiveMaximum
    ) {
      return `must be less than ${property.exclusiveMaximum}`;
    }
    return null;
  }
  if (property.minLength !== undefined && value.length < property.minLength) {
    return `must be at least ${property.minLength} characters`;
  }
  if (property.maxLength !== undefined && value.length > property.maxLength) {
    return `must be at most ${property.maxLength} characters`;
  }
  if (property.pattern && !new RegExp(property.pattern, 'u').test(value)) {
    return `must match ${property.pattern}`;
  }
  if (property.format === 'uri' && !URL.canParse(value)) {
    return 'must be a URL';
  }
  return null;
}

function fitsType(type, value) {
  switch (type) {
    case 'integer':
      return /^[+-]?\d+$/.test(value.trim());
    case 'number':
      return value.trim() !== '' && Number.isFinite(Number(value));
    case 'boolean':
      return value === 'true' || value === 'false';
    case 'string':
      return true;
    default:
      return true;
  }
}

export const HEADER = '# Written by `pnpm env:sync`';

/** A package's .env: a header saying where it came from, then its values. */
export function renderPackageEnv(pkg, values) {
  const back = pkg.dir
    .split('/')
    .map(() => '..')
    .join('/');
  return [
    `${HEADER} from the root .env (${back}/.env): edit that one and run it`,
    `# again. Variables: ${pkg.schemaPath.slice(pkg.dir.length + 1)}.`,
    ...values.map(({ name, raw }) => `${name}=${raw}`),
    '',
  ].join('\n');
}

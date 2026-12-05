import type {
  Context,
  RedactDecision,
  Redaction,
  TransformDecision,
} from './types.js';

/** What a `mask` without a replacement puts in place. */
export const MASK = '[REDACTED]';

/** Longer patterns are refused (regular expressions run on Hephaestus). */
const MAX_PATTERN_LENGTH = 1000;

/** A decision that can't be applied (a bad path, pattern or value). */
export class UnappliableDecisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnappliableDecisionError';
  }
}

/**
 * The context with a `redact` or `transform` decision applied, as a new
 * object (the one given is left alone). A `transform` applies its operations
 * in order, then its `redactions` (Aether's extension: Themis's dispatcher
 * merges the sets' redactions and transformations into one decision).
 *
 * Paths are APS's dot notation from the context's root (`messages.0.content`,
 * `arguments.query`); a numeric segment indexes an array and `*` (Aether's
 * extension) stands for every element or key. A redaction whose path finds
 * nothing does nothing; `set`, `prepend` and `append` create missing object
 * keys.
 */
export function applyDecision<C extends Context>(
  context: C,
  decision: RedactDecision | TransformDecision,
): C {
  const copy = structuredClone(context);
  if (decision.decision === 'transform') {
    const operations = decision.transformation?.operations;
    if (!Array.isArray(operations)) {
      throw new UnappliableDecisionError('a transformation needs operations');
    }
    for (const operation of operations) {
      transform(copy, operation);
    }
  }
  for (const redaction of decision.redactions ?? []) {
    redact(copy, redaction);
  }
  return copy;
}

type Container = Record<string, unknown> | unknown[];

interface Slot {
  parent: Container;
  key: string | number;
}

function segmentsOf(path: unknown): string[] {
  if (typeof path !== 'string' || path === '') {
    throw new UnappliableDecisionError(`'${String(path)}' isn't a field path`);
  }
  const segments = path.split('.');
  if (segments.some((segment) => segment === '')) {
    throw new UnappliableDecisionError(`'${path}' isn't a field path`);
  }
  return segments;
}

function isContainer(value: unknown): value is Container {
  return typeof value === 'object' && value !== null;
}

function childKey(parent: Container, segment: string): string | number | null {
  if (Array.isArray(parent)) {
    return /^\d+$/.test(segment) ? Number(segment) : null;
  }
  // Never walk into the prototype.
  return segment === '__proto__' ||
    segment === 'constructor' ||
    segment === 'prototype'
    ? null
    : segment;
}

function keysOf(parent: Container): (string | number)[] {
  return Array.isArray(parent)
    ? parent.map((_, index) => index)
    : Object.keys(parent);
}

function get(parent: Container, key: string | number): unknown {
  return Array.isArray(parent)
    ? parent[key as number]
    : Object.hasOwn(parent, key)
      ? parent[key as string]
      : undefined;
}

/**
 * The slots a path names. With `create`, missing object keys on the way are
 * made (objects), as is the last one (left for the caller to set).
 */
function slots(root: Container, segments: string[], create: boolean): Slot[] {
  let current: Slot[] = [];
  let parents: Container[] = [root];
  segments.forEach((segment, depth) => {
    const last = depth === segments.length - 1;
    current = [];
    for (const parent of parents) {
      const keys =
        segment === '*'
          ? keysOf(parent)
          : [childKey(parent, segment)].filter(
              (key): key is string | number => key !== null,
            );
      for (const key of keys) {
        if (
          !last &&
          get(parent, key) === undefined &&
          create &&
          segment !== '*'
        ) {
          if (Array.isArray(parent)) continue;
          parent[key as string] = {};
        }
        current.push({ parent, key });
      }
    }
    parents = current
      .map(({ parent, key }) => get(parent, key))
      .filter(isContainer);
  });
  return current;
}

function transform(
  root: Container,
  operation: { op?: unknown; field?: unknown; value?: unknown },
): void {
  const segments = segmentsOf(operation.field);
  const targets = slots(root, segments, true);
  if (targets.length === 0) {
    throw new UnappliableDecisionError(
      `'${String(operation.field)}' names nothing`,
    );
  }
  for (const { parent, key } of targets) {
    const current = get(parent, key);
    const value = structuredClone(operation.value);
    switch (operation.op) {
      case 'set':
        put(parent, key, value);
        break;
      case 'prepend':
      case 'append': {
        const before = operation.op === 'prepend';
        if (current === undefined) {
          put(parent, key, Array.isArray(value) ? value : value);
        } else if (typeof current === 'string' && typeof value === 'string') {
          put(parent, key, before ? value + current : current + value);
        } else if (Array.isArray(current)) {
          if (before) current.unshift(value);
          else current.push(value);
        } else {
          throw new UnappliableDecisionError(
            `can't ${operation.op} to '${String(operation.field)}': it's neither text nor a list`,
          );
        }
        break;
      }
      default:
        throw new UnappliableDecisionError(
          `'${String(operation.op)}' isn't an operation (set, prepend, append)`,
        );
    }
  }
}

function put(parent: Container, key: string | number, value: unknown): void {
  if (Array.isArray(parent)) parent[key as number] = value;
  else parent[key as string] = value;
}

function redact(root: Container, redaction: Redaction): void {
  const segments = segmentsOf(redaction.field);
  const pattern = patternOf(redaction);
  const targets = slots(root, segments, false).filter(
    ({ parent, key }) => get(parent, key) !== undefined,
  );
  switch (redaction.strategy) {
    case 'remove':
      // From the end, so the indices of what's left stay right.
      for (const { parent, key } of [...targets].reverse()) {
        if (Array.isArray(parent)) parent.splice(key as number, 1);
        else delete parent[key as string];
      }
      return;
    case 'mask':
      for (const { parent, key } of targets) {
        const replacement = redaction.replacement ?? MASK;
        put(
          parent,
          key,
          pattern
            ? replaceIn(get(parent, key), pattern, replacement)
            : replacement,
        );
      }
      return;
    case 'replace':
      if (!pattern) {
        throw new UnappliableDecisionError(
          `replacing in '${redaction.field}' needs a pattern`,
        );
      }
      for (const { parent, key } of targets) {
        put(
          parent,
          key,
          replaceIn(get(parent, key), pattern, redaction.replacement ?? ''),
        );
      }
      return;
    default:
      throw new UnappliableDecisionError(
        `'${String(redaction.strategy)}' isn't a redaction strategy (mask, remove, replace)`,
      );
  }
}

function patternOf(redaction: Redaction): RegExp | null {
  if (redaction.pattern === undefined) return null;
  if (
    typeof redaction.pattern !== 'string' ||
    redaction.pattern.length > MAX_PATTERN_LENGTH
  ) {
    throw new UnappliableDecisionError(
      `the pattern for '${redaction.field}' isn't text of at most ${MAX_PATTERN_LENGTH} characters`,
    );
  }
  try {
    return new RegExp(redaction.pattern, 'g');
  } catch (error) {
    throw new UnappliableDecisionError(
      `the pattern for '${redaction.field}' isn't a regular expression: ${(error as Error).message}`,
    );
  }
}

/** The pattern replaced in every text within the value (objects and lists too). */
function replaceIn(
  value: unknown,
  pattern: RegExp,
  replacement: string,
): unknown {
  if (typeof value === 'string')
    return value.replace(pattern, () => replacement);
  if (Array.isArray(value)) {
    return value.map((item) => replaceIn(item, pattern, replacement));
  }
  if (isContainer(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        replaceIn(item, pattern, replacement),
      ]),
    );
  }
  return value;
}

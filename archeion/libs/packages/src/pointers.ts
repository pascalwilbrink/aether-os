/**
 * JSON pointers (RFC 6901) into a package's parameters, and the schema each
 * one lands on (`../../docs/archeion.md`, Files rendered from part of the
 * model): files and dependencies name parts of the one root schema instead
 * of carrying schemas of their own.
 */

/** A pointer's segments (`/a~1b/c` → `['a/b', 'c']`), or null when it isn't one. */
export function pointerSegments(pointer: string): string[] | null {
  if (!pointer.startsWith('/')) return null;
  const segments = pointer.slice(1).split('/');
  if (segments.some((segment) => /~(?![01])/.test(segment))) return null;
  return segments.map((segment) =>
    segment.replace(/~1/g, '/').replace(/~0/g, '~'),
  );
}

function escapeSegment(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** The value a pointer names in the parameters, or undefined. */
export function valueAt(value: unknown, pointer: string): unknown {
  const segments = pointerSegments(pointer);
  if (!segments) return undefined;
  let at: unknown = value;
  for (const segment of segments) {
    if (Array.isArray(at)) {
      if (!/^(0|[1-9][0-9]*)$/.test(segment)) return undefined;
      at = at[Number(segment)];
    } else if (typeof at === 'object' && at !== null) {
      if (!Object.hasOwn(at, segment)) return undefined;
      at = (at as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return at;
}

/** Where a pointer lands in the schema: the subschema and its location (`#/properties/entities/items`). */
export interface SchemaTarget {
  schema: Record<string, unknown>;
  location: string;
}

type Schema = Record<string, unknown>;

const isSchema = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Follows local `$ref`s (`#/$defs/x`) to the schema they name. */
function follow(
  root: Schema,
  schema: Schema,
  location: string,
): SchemaTarget | null {
  let current = schema;
  let at = location;
  for (let hops = 0; typeof current.$ref === 'string'; hops++) {
    const ref = current.$ref;
    if (hops > 10 || !ref.startsWith('#')) return null;
    const target = ref === '#' ? root : schemaAt(root, ref.slice(1));
    if (!target) return null;
    current = target;
    at = ref;
  }
  return { schema: current, location: at };
}

function schemaAt(root: Schema, pointer: string): Schema | null {
  const segments = pointerSegments(pointer);
  if (!segments) return null;
  let at: unknown = root;
  for (const segment of segments) {
    if (!isSchema(at) && !Array.isArray(at)) return null;
    at = (at as Record<string, unknown>)[segment];
  }
  return isSchema(at) ? at : null;
}

/**
 * The subschema a pointer into the parameters lands on: through
 * `properties` (or an object's `additionalProperties`), an array's
 * `items` for a numeric segment, and local `$ref`s. Null when the schema
 * doesn't describe it.
 */
export function schemaTarget(
  root: Schema,
  pointer: string,
): SchemaTarget | null {
  const segments = pointerSegments(pointer);
  if (!segments) return null;
  let target = follow(root, root, '#');
  for (const segment of segments) {
    if (!target) return null;
    const { schema, location } = target;
    const properties = schema.properties;
    if (isSchema(properties) && isSchema(properties[segment])) {
      target = follow(
        root,
        properties[segment],
        `${location}/properties/${escapeSegment(segment)}`,
      );
    } else if (/^(0|[1-9][0-9]*)$/.test(segment) && isSchema(schema.items)) {
      target = follow(root, schema.items, `${location}/items`);
    } else if (isSchema(schema.additionalProperties)) {
      target = follow(
        root,
        schema.additionalProperties,
        `${location}/additionalProperties`,
      );
    } else {
      return null;
    }
  }
  return target;
}

/** The items' schema of the list a pointer lands on (what an `each` file sees). */
export function itemsTarget(
  root: Schema,
  pointer: string,
): SchemaTarget | null {
  const list = schemaTarget(root, pointer);
  if (!list || !isSchema(list.schema.items)) return null;
  return follow(root, list.schema.items, `${list.location}/items`);
}

/** Whether a schema says its value is of a type (`type: x` or a list with x). */
export function hasType(schema: Schema, type: string): boolean {
  const declared = schema.type;
  return Array.isArray(declared)
    ? declared.includes(type) &&
        declared.every((t) => t === type || t === 'null')
    : declared === type;
}

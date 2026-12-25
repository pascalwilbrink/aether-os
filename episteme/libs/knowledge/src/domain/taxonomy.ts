/**
 * The organization's taxonomy (episteme/CLAUDE.md, Classification): a
 * shallow category tree and, per knowledge type, the metadata fields its
 * resources carry. Pure: no Nest, no TypeORM.
 */

export type MetadataFieldType =
  'text' | 'number' | 'date' | 'boolean' | 'select' | 'url';

export interface MetadataField {
  key: string;
  label: string;
  description: string | null;
  type: MetadataFieldType;
  required: boolean;
  options: string[] | null;
}

export type MetadataValue = string | number | boolean;
export type Metadata = Record<string, MetadataValue>;

export interface Problem {
  pointer: string;
  detail: string;
}

/** The deepest a category goes: a top-level one and its children. */
export const MAX_CATEGORY_DEPTH = 2;
export const MAX_TEXT_LENGTH = 2000;

/** A category's name as stored (trimmed, inner whitespace collapsed); compared ignoring case. */
export function categoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Fields as stored: trimmed labels, `required` set, options only on a `select`, deduplicated. */
export function normalizeFields(
  fields: readonly {
    key: string;
    label: string;
    description?: string | null;
    type: MetadataFieldType;
    required?: boolean;
    options?: string[] | null;
  }[],
): MetadataField[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label.trim(),
    description: field.description?.trim() || null,
    type: field.type,
    required: field.required ?? false,
    options:
      field.type === 'select'
        ? [...new Set((field.options ?? []).map((o) => o.trim()))].filter(
            (o) => o.length > 0,
          )
        : null,
  }));
}

/** What's wrong with a schema's fields: repeated keys, a `select` without options, options elsewhere. */
export function fieldProblems(
  fields: readonly MetadataField[],
  given: readonly { options?: string[] | null }[] = fields,
): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    if (seen.has(field.key)) {
      problems.push({
        pointer: `/fields/${index}/key`,
        detail: `"${field.key}" is used by another field.`,
      });
    }
    seen.add(field.key);
    if (field.label.length === 0) {
      problems.push({
        pointer: `/fields/${index}/label`,
        detail: 'A field needs a label.',
      });
    }
    if (field.type === 'select' && (field.options ?? []).length === 0) {
      problems.push({
        pointer: `/fields/${index}/options`,
        detail: 'A select needs its options.',
      });
    }
    const options = given[index]?.options;
    if (field.type !== 'select' && options && options.length > 0) {
      problems.push({
        pointer: `/fields/${index}/options`,
        detail: `Only a select has options, not a ${field.type}.`,
      });
    }
  });
  return problems;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Metadata checked against a type's fields (none when the type has no
 * schema): unknown keys, missing required ones and values of the wrong
 * kind are problems, pointing at `/metadata/{key}`. Returns the metadata as
 * stored: text trimmed, empty text left out, keys in the schema's order.
 */
export function checkMetadata(
  fields: readonly MetadataField[],
  metadata: Readonly<Record<string, unknown>>,
): { metadata: Metadata; problems: Problem[] } {
  const problems: Problem[] = [];
  const byKey = new Map(fields.map((field) => [field.key, field]));
  for (const key of Object.keys(metadata)) {
    if (!byKey.has(key)) {
      problems.push({
        pointer: `/metadata/${key}`,
        detail:
          fields.length === 0
            ? 'This kind of knowledge has no metadata fields.'
            : `"${key}" isn't one of this kind's metadata fields.`,
      });
    }
  }
  const stored: Metadata = {};
  for (const field of fields) {
    const pointer = `/metadata/${field.key}`;
    let value = metadata[field.key];
    if (typeof value === 'string') value = value.trim();
    if (value === undefined || value === null || value === '') {
      if (field.required) {
        problems.push({ pointer, detail: `${field.label} is required.` });
      }
      continue;
    }
    const problem = valueProblem(field, value);
    if (problem) {
      problems.push({ pointer, detail: problem });
      continue;
    }
    stored[field.key] = value as MetadataValue;
  }
  return { metadata: stored, problems };
}

function valueProblem(field: MetadataField, value: unknown): string | null {
  switch (field.type) {
    case 'text':
      if (typeof value !== 'string') return `${field.label} must be text.`;
      return value.length > MAX_TEXT_LENGTH
        ? `${field.label} is at most ${MAX_TEXT_LENGTH} characters.`
        : null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : `${field.label} must be a number.`;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${field.label} is yes or no.`;
    case 'date':
      return typeof value === 'string' && isDate(value)
        ? null
        : `${field.label} must be a date (YYYY-MM-DD).`;
    case 'url':
      return typeof value === 'string' && isUrl(value)
        ? null
        : `${field.label} must be an http or https address.`;
    case 'select':
      return typeof value === 'string' && (field.options ?? []).includes(value)
        ? null
        : `${field.label} must be one of: ${(field.options ?? []).join(', ')}.`;
  }
}

/**
 * A scaffold's parameters as form fields (docs/archeion.md, Parameters):
 * the top-level properties of its version's JSON Schema, read back into the
 * parameters' JSON. Atlas's `lib/kits.ts` does the same for a kit's new
 * project; here without its model choice (a `model` parameter is text) and
 * with a task template's `{{input}}` placeholders allowed in any field.
 * Tested (`scaffold-parameters.test.ts`).
 */

/** One of a scaffold's top-level parameters, as a form field. */
export interface ParameterField {
  name: string;
  label: string;
  description: string | null;
  required: boolean;
  kind: "text" | "number" | "integer" | "boolean" | "choice" | "json";
  choices: string[];
  /** The schema's default, as the field's text ("on" for a checked box). */
  initial: string;
}

type Schema = {
  type?: unknown;
  title?: unknown;
  description?: unknown;
  enum?: unknown;
  default?: unknown;
  properties?: Record<string, Schema>;
  required?: unknown;
};

/** A field's text is a placeholder: `{{name}}`, filled from a template's inputs. */
const PLACEHOLDER = /^\{\{\s*[A-Za-z_][\w.-]*\s*\}\}$/;

/** The schema's top-level parameters, in its order; none when it has none. */
export function parameterFields(schema: unknown): ParameterField[] {
  const root = (schema ?? {}) as Schema;
  const required = new Set(Array.isArray(root.required) ? root.required : []);
  return Object.entries(root.properties ?? {}).map(([name, property]) => {
    const kind = kindOf(property);
    return {
      name,
      label: typeof property.title === "string" ? property.title : name,
      description:
        typeof property.description === "string" ? property.description : null,
      required: required.has(name),
      kind,
      choices: kind === "choice" ? (property.enum as string[]) : [],
      initial: asText(kind, property.default),
    };
  });
}

function kindOf(property: Schema): ParameterField["kind"] {
  if (
    Array.isArray(property.enum) &&
    property.enum.length > 0 &&
    property.enum.every((v) => typeof v === "string")
  ) {
    return "choice";
  }
  switch (property.type) {
    case "string":
      return "text";
    case "number":
      return "number";
    case "integer":
      return "integer";
    case "boolean":
      return "boolean";
    default:
      return "json";
  }
}

function asText(kind: ParameterField["kind"], value: unknown): string {
  if (value === undefined || value === null) return "";
  if (kind === "boolean") return value === true ? "on" : "";
  if (kind === "json") return JSON.stringify(value, null, 2);
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * The fields' texts from parameters already chosen (a refused form, a
 * template's next version), else each field's default. Parameters the
 * schema doesn't name are returned apart, so they aren't lost.
 */
export function fieldValuesOf(
  fields: ParameterField[],
  parameters: Record<string, unknown> | null,
): { values: Record<string, string>; unknown: string[] } {
  const values: Record<string, string> = {};
  for (const field of fields) {
    values[field.name] =
      parameters && field.name in parameters
        ? asText(field.kind, parameters[field.name])
        : field.initial;
  }
  const names = new Set(fields.map((field) => field.name));
  return {
    values,
    unknown: Object.keys(parameters ?? {}).filter((name) => !names.has(name)),
  };
}

/**
 * The parameters from the fields' texts: empty optional fields left out
 * (Archeion fills in defaults), numbers and JSON parsed. With
 * `placeholders` (a task template), a field holding only `{{input}}` is
 * kept as that text, whatever its type, for the template's inputs to fill.
 * Archeion checks the rest against the schema.
 */
export function parametersOf(
  fields: ParameterField[],
  values: Record<string, string>,
  placeholders = false,
): { parameters: Record<string, unknown> } | { error: string } {
  const parameters: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = (values[field.name] ?? "").trim();
    if (field.kind === "boolean") {
      parameters[field.name] = raw === "on";
      continue;
    }
    if (raw === "") {
      if (field.required) return { error: `${field.label} is required.` };
      continue;
    }
    if (placeholders && PLACEHOLDER.test(raw)) {
      parameters[field.name] = raw;
      continue;
    }
    if (field.kind === "number" || field.kind === "integer") {
      const number = Number(raw);
      if (
        !Number.isFinite(number) ||
        (field.kind === "integer" && !Number.isInteger(number))
      ) {
        return {
          error: `${field.label} must be ${field.kind === "integer" ? "a whole number" : "a number"}.`,
        };
      }
      parameters[field.name] = number;
    } else if (field.kind === "json") {
      try {
        parameters[field.name] = JSON.parse(raw);
      } catch {
        return { error: `${field.label} isn't valid JSON.` };
      }
    } else {
      parameters[field.name] = raw;
    }
  }
  return { parameters };
}

/** The parameters' JSON as a form holds it; null when it isn't an object. */
export function parametersFromJson(
  text: string | undefined,
): Record<string, unknown> | null {
  if (!text?.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

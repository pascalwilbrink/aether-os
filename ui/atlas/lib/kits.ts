/**
 * New projects from a starter kit: the parameter fields a kit's JSON Schema
 * asks for, read back from the form, and how a provisioning plan and its
 * application read. Tested (`kits.test.ts`).
 */

/** One of a kit's top-level parameters, as a form field. */
export interface ParameterField {
  name: string;
  label: string;
  description: string | null;
  required: boolean;
  kind: "text" | "number" | "integer" | "boolean" | "choice" | "json";
  choices: string[];
  /** What the field starts with, as text ("on" for a checked box). */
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

/** The kit's top-level parameters, in the schema's order. */
export function parameterFields(schema: unknown): ParameterField[] {
  const root = (schema ?? {}) as Schema;
  const required = new Set(Array.isArray(root.required) ? root.required : []);
  return Object.entries(root.properties ?? {}).map(([name, property]) => {
    const kind = kindOf(property);
    const fallback = property.default;
    return {
      name,
      label: typeof property.title === "string" ? property.title : name,
      description:
        typeof property.description === "string" ? property.description : null,
      required: required.has(name),
      kind,
      choices: kind === "choice" ? (property.enum as string[]) : [],
      initial:
        fallback === undefined
          ? ""
          : kind === "boolean"
            ? fallback === true
              ? "on"
              : ""
            : kind === "json"
              ? JSON.stringify(fallback, null, 2)
              : String(fallback),
    };
  });
}

function kindOf(property: Schema): ParameterField["kind"] {
  if (
    Array.isArray(property.enum) &&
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

/** The field's name in the form: apart from the project's own fields. */
export const parameterInput = (name: string) => `parameter.${name}`;

/**
 * The parameters from the form: empty optional fields left out (Archeion
 * fills in defaults), numbers and JSON parsed. Archeion checks the rest
 * against the schema.
 */
export function parametersFrom(
  fields: ParameterField[],
  value: (name: string) => string,
): { parameters: Record<string, unknown> } | { error: string } {
  const parameters: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = value(parameterInput(field.name)).trim();
    if (field.kind === "boolean") {
      parameters[field.name] = raw === "on";
      continue;
    }
    if (raw === "") {
      if (field.required) return { error: `${field.label} is required.` };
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

/** A plan step in words: what it makes, and where. */
export function stepLabel(step: { service: string; type: string }): string {
  const labels: Record<string, string> = {
    "polis/project": "Project",
    "polis/department": "Department",
    "polis/team": "Team",
    "agora/agent": "Agent, its first version published",
    "hephaestus/task":
      "Setup task: writes the files, then an agent finishes the work",
    "proxenos/repository-link": "Repository linked to the project",
    "kairos/automation": "Automation in the project",
    "polis/project-role":
      "The setup task’s service account made an editor of the project",
  };
  return (
    labels[`${step.service}/${step.type}`] ?? `${step.service} ${step.type}`
  );
}

/** A step's name from its request (a project's, an agent's or a task's title). */
export function stepName(request: Record<string, unknown>): string | null {
  for (const key of ["name", "title"]) {
    const value = request[key];
    if (typeof value === "string" && value) return value;
  }
  return null;
}

/** Whether a plan makes or names a project (a repository can only be linked to one). */
export function planHasProject(plan: {
  projectId: string | null;
  steps: { service: string; type: string }[];
}): boolean {
  return (
    plan.projectId !== null ||
    plan.steps.some(
      (step) => step.service === "polis" && step.type === "project",
    )
  );
}

/** Whether a plan has a setup task, which runs as a service account. */
export const planHasSetup = (plan: { steps: { service: string }[] }) =>
  plan.steps.some((step) => step.service === "hephaestus");

export const APPLICATION_LABEL: Record<
  "running" | "stopped" | "completed",
  string
> = {
  running: "Being applied",
  stopped: "Stopped",
  completed: "Done",
};

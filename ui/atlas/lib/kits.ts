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
  /**
   * `model`: a kit's `modelProvider` and `model` parameters, offered as one
   * choice of Pylon's catalogue (`provider/model`, `modelValue`).
   */
  kind: "text" | "number" | "integer" | "boolean" | "choice" | "json" | "model";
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

/** A model of Pylon's catalogue as a kit's model field's value. */
export const modelValue = (provider: string, model: string) =>
  `${provider}/${model}`;

/** A model field's value (`provider/model`) read back; null when it isn't one. */
export function modelFrom(
  raw: string,
): { modelProvider: string; model: string } | null {
  const value = raw.trim();
  const at = value.indexOf("/");
  if (at <= 0 || at === value.length - 1) return null;
  return { modelProvider: value.slice(0, at), model: value.slice(at + 1) };
}

/** The setup agent's model, as a model field (onboarding, `KitParameter`). */
export const SETUP_AGENT_MODEL: ParameterField = {
  name: "setupAgent",
  label: "The setup agent's model",
  description:
    "The kit writes files, then an agent finishes the setup (installs, builds, checks). Onboarding makes that agent on this model.",
  required: true,
  kind: "model",
  choices: [],
  initial: "",
};

/** A model the model field offers. */
export interface ModelChoice {
  value: string;
  label: string;
  provider: string;
}

/**
 * The kit's top-level parameters, in the schema's order. A kit with string
 * parameters `modelProvider` and `model` (the agents it makes run on one)
 * gets one `model` field instead, where `model` was.
 */
export function parameterFields(schema: unknown): ParameterField[] {
  const root = (schema ?? {}) as Schema;
  const required = new Set(Array.isArray(root.required) ? root.required : []);
  const properties = root.properties ?? {};
  const withModel =
    properties.modelProvider?.type === "string" &&
    properties.model?.type === "string";
  return Object.entries(properties).flatMap(
    ([name, property]): ParameterField[] => {
      if (withModel && name === "modelProvider") return [];
      if (withModel && name === "model") {
        const provider = properties.modelProvider.default;
        return [
          {
            name,
            label: "Model",
            description:
              "What its agents run on, from the platform's model catalogue.",
            required: required.has("model") || required.has("modelProvider"),
            kind: "model",
            choices: [],
            initial:
              typeof provider === "string" &&
              typeof property.default === "string"
                ? modelValue(provider, property.default)
                : "",
          },
        ];
      }
      const kind = kindOf(property);
      const fallback = property.default;
      return [
        {
          name,
          label: typeof property.title === "string" ? property.title : name,
          description:
            typeof property.description === "string"
              ? property.description
              : null,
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
        },
      ];
    },
  );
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
    if (field.kind === "model") {
      const model = modelFrom(raw);
      if (!model) return { error: "Choose a model." };
      parameters.modelProvider = model.modelProvider;
      parameters.model = model.model;
    } else if (field.kind === "number" || field.kind === "integer") {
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
    "agora/skill": "Skill, with its first version",
    "hephaestus/task":
      "Setup task: writes the files, then an agent finishes the work",
    "proxenos/repository": "New repository on GitHub",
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

/**
 * A new repository's name to suggest: the slug of the project the plan
 * makes, else the kit's name, kept to GitHub's characters.
 */
export function repositoryNameFor(plan: {
  source: { name: string };
  steps: { service: string; type: string; request: Record<string, unknown> }[];
}): string {
  const project = plan.steps.find(
    (step) => step.service === "polis" && step.type === "project",
  );
  const slug = project?.request.slug;
  const name = typeof slug === "string" && slug ? slug : plan.source.name;
  return name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 100);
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

/**
 * The apply form's repository choice that asks Proxenos for a new
 * repository on GitHub (Initium's `newRepository`).
 */
export const NEW_REPOSITORY = "new";

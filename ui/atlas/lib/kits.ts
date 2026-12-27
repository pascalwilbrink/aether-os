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
    "hephaestus/task-template": "Task template in the project",
    "ergon/work-template": "Work template in the project",
    "agora/council": "Council, its first version published",
    "kairos/workflow": "Workflow in the project, its first version published",
    "themis/policy-set": "Policy set, its first version checked and published",
    "episteme/resource":
      "Knowledge in the project, a draft for review, with you as its owner",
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
export const planHasSetup = (plan: {
  steps: { service: string; type: string }[];
}) =>
  plan.steps.some(
    (step) => step.service === "hephaestus" && step.type === "task",
  );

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

/** A file of a package as Archeion takes it (`PackageFileInput`). */
export interface PackageFile {
  path: string;
  content: string;
  encoding: "utf8" | "base64";
}

/** Archeion's limits on a package (`PackageRequest`): 500 files, 10 MiB. */
export const PACKAGE_LIMITS = { files: 500, bytes: 10 * 1024 * 1024 };

/**
 * A chosen folder's files as a package: paths relative to the folder (its
 * own name dropped, as a browser gives `webkitRelativePath`), text as UTF-8
 * and anything else as base64, sorted, hidden files at its root and
 * `.DS_Store` left out. An error when there's nothing to send, no
 * `archeion.yaml` at its root, or it's past Archeion's limits.
 */
export function packageFrom(
  files: { path: string; bytes: Uint8Array }[],
): { files: PackageFile[] } | { error: string } {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const slashed = files.map((file) => ({
    ...file,
    path: file.path.replace(/\\/g, "/"),
  }));
  // A folder's files all start with its name: drop it.
  const first = slashed[0]?.path.split("/")[0];
  const inFolder =
    slashed.length > 0 &&
    slashed.every((file) => file.path.startsWith(`${first}/`));
  const result: PackageFile[] = [];
  let bytes = 0;
  for (const file of slashed) {
    const path = inFolder ? file.path.slice(first!.length + 1) : file.path;
    const name = path.split("/").pop() ?? "";
    if (name === ".DS_Store" || (!path.includes("/") && name.startsWith(".")))
      continue;
    bytes += file.bytes.byteLength;
    let text: string | null;
    try {
      text = decoder.decode(file.bytes);
    } catch {
      text = null;
    }
    result.push(
      text === null
        ? {
            path,
            content: base64Of(file.bytes),
            encoding: "base64",
          }
        : { path, content: text, encoding: "utf8" },
    );
  }
  result.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (result.length === 0) return { error: "Choose the package's folder." };
  if (!result.some((file) => file.path === "archeion.yaml")) {
    return {
      error:
        "There's no archeion.yaml at the folder's root: choose the package's own folder.",
    };
  }
  if (result.length > PACKAGE_LIMITS.files) {
    return {
      error: `A package has at most ${PACKAGE_LIMITS.files} files; this one has ${result.length}.`,
    };
  }
  if (bytes > PACKAGE_LIMITS.bytes) {
    return { error: "A package is at most 10 MiB." };
  }
  return { files: result };
}

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * A template's type from its manifest: `resource` when its `spec` has a
 * `resource` key, else `files` (Archeion checks the package itself; this
 * only says which kind of template to create for it).
 */
export function templateTypeOf(manifest: string): "resource" | "files" {
  const lines = manifest.split(/\r?\n/);
  const spec = lines.findIndex((line) => /^spec:\s*(#.*)?$/.test(line));
  if (spec === -1) {
    return /^spec:\s*\{.*\bresource\s*:/m.test(manifest) ? "resource" : "files";
  }
  let indent: number | null = null;
  for (const line of lines.slice(spec + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const own = line.length - line.trimStart().length;
    if (own === 0) break;
    indent ??= own;
    if (own === indent && /^resource\s*:/.test(line.trimStart()))
      return "resource";
  }
  return "files";
}

/** What a catalog version may do next, by its status (Archeion's transitions). */
export function versionActions(status: string): ("publish" | "deprecate")[] {
  return status === "draft"
    ? ["publish"]
    : status === "published"
      ? ["deprecate"]
      : [];
}

/**
 * A zip's entries as the files `packageFrom` reads: folders and the
 * `__MACOSX/` a Mac adds left out (a single top folder is dropped there).
 */
export function zipEntries(
  entries: Record<string, Uint8Array>,
): { path: string; bytes: Uint8Array }[] {
  return Object.entries(entries)
    .filter(
      ([path]) =>
        !path.endsWith("/") &&
        !path.startsWith("__MACOSX/") &&
        !path.includes("/__MACOSX/"),
    )
    .map(([path, bytes]) => ({ path, bytes }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The organization an item is offered to: its ID, as Polis gives it. */
export function shareRecipient(
  value: string,
  ownId: string,
): { organizationId: string } | { error: string } {
  const organizationId = value.trim().toLowerCase();
  if (!UUID.test(organizationId)) {
    return {
      error:
        "Enter the organization's ID (its owners find it on their Settings page).",
    };
  }
  if (organizationId === ownId.toLowerCase()) {
    return {
      error: "That's this organization: its items are its own already.",
    };
  }
  return { organizationId };
}

/** A share's status, as the owner and the other organization read it. */
export function shareStatusLabel(
  status: "offered" | "accepted" | "declined" | "revoked",
): string {
  return {
    offered: "Offered, waiting for them to accept",
    accepted: "Accepted",
    declined: "Declined",
    revoked: "Revoked",
  }[status];
}

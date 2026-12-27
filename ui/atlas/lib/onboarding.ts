import type { components } from "./api/generated/initium-api";

/**
 * The onboarding wizard's rules, without React or HTTP: its steps (Initium's,
 * then a review), which one to show, and checking what was typed before
 * it's sent.
 */
type Schemas = components["schemas"];
export type Onboarding = Schemas["OnboardingResponse"];
export type StepKey = Schemas["Step"] | "review";
export type StepStatus = Schemas["StepStatus"];

export const ONBOARDING_STEPS: {
  key: StepKey;
  label: string;
  title: string;
  description: string;
}[] = [
  {
    key: "organization",
    label: "Organization",
    title: "Create your organization",
    description:
      "Everything in Aether-os belongs to one. You become its owner.",
  },
  {
    key: "structure",
    label: "Structure",
    title: "Shape how you work",
    description:
      "Departments group projects and people; teams work together across them.",
  },
  {
    key: "modelKey",
    label: "Models",
    title: "Connect a model provider",
    description: "Your agents call models with your organization's own key.",
  },
  {
    key: "github",
    label: "GitHub",
    title: "Connect GitHub",
    description:
      "A project's code lives in a repository, and a kit can start one for you.",
  },
  {
    key: "project",
    label: "Project",
    title: "Start a first project",
    description:
      "Agents, tasks and knowledge live in projects, and a project can start from a kit.",
  },
  {
    key: "invitations",
    label: "People",
    title: "Invite your colleagues",
    description:
      "They get their role once they sign up with the address you enter.",
  },
  {
    key: "review",
    label: "Review",
    title: "Review and finish",
    description: "This is what you've set up so far.",
  },
];

/** A step's status; without an onboarding, or for the review, `pending`. */
export function statusOf(
  onboarding: Onboarding | null,
  key: StepKey,
): StepStatus {
  return !onboarding || key === "review"
    ? "pending"
    : onboarding.steps[key].status;
}

/** The step to go on with: Initium's next one, or the review. */
export function currentStep(onboarding: Onboarding | null): StepKey {
  return onboarding ? (onboarding.nextStep ?? "review") : "organization";
}

/** Whether a step can be opened: the current one, and those done or skipped. */
export function mayOpen(onboarding: Onboarding | null, key: StepKey): boolean {
  const status = statusOf(onboarding, key);
  return (
    key === currentStep(onboarding) || status === "done" || status === "skipped"
  );
}

/** The step `?step=` asks for, if it can be opened; otherwise the current one. */
export function stepToShow(
  onboarding: Onboarding | null,
  asked: string | string[] | undefined,
): StepKey {
  const key = ONBOARDING_STEPS.find((step) => step.key === asked)?.key;
  return key && mayOpen(onboarding, key) ? key : currentStep(onboarding);
}

/** A name made into a slug, as Initium does ("" when nothing is left of it). */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
}

/** What's wrong with a name and its slug, or null. */
export function namedError(
  what: string,
  item: { name: string; slug: string },
): string | null {
  if (!item.name.trim()) return `Give the ${what} a name.`;
  if (
    item.slug.length < 3 ||
    item.slug.length > 63 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(item.slug)
  ) {
    return `The slug of ${item.name.trim()} needs 3 to 63 lowercase letters, digits and single dashes.`;
  }
  return null;
}

export interface DepartmentRow {
  key: string;
  name: string;
  slug: string;
}
export interface TeamRow extends DepartmentRow {
  departmentKeys: string[];
}

/** Rows without a name are left out; teams lose departments that went with them. */
export function structureRequest(
  departments: DepartmentRow[],
  teams: TeamRow[],
): Schemas["StructureStepRequest"] & {
  departments: DepartmentRow[];
  teams: TeamRow[];
} {
  const clean = <T extends DepartmentRow>(rows: T[]) =>
    rows
      .filter((row) => row.name.trim())
      .map((row) => ({ ...row, name: row.name.trim(), description: "" }));
  const kept = clean(departments);
  const keys = new Set(kept.map((department) => department.key));
  return {
    departments: kept,
    teams: clean(teams).map((team) => ({
      ...team,
      departmentKeys: team.departmentKeys.filter((key) => keys.has(key)),
    })),
  };
}

export function structureError(
  request: ReturnType<typeof structureRequest>,
): string | null {
  if (request.departments.length + request.teams.length === 0) {
    return "Add a department or a team, or skip this step.";
  }
  for (const [what, rows] of [
    ["department", request.departments],
    ["team", request.teams],
  ] as const) {
    const slugs = new Set<string>();
    for (const row of rows) {
      const error = namedError(what, row);
      if (error) return error;
      if (slugs.has(row.slug)) return `Two ${what}s have the slug ${row.slug}.`;
      slugs.add(row.slug);
    }
  }
  return null;
}

export type InvitationRow = Schemas["InvitationPlan"] & {
  departmentKeys: string[];
};

/** Rows with neither a name nor an address are left out. */
export function invitationRows(rows: InvitationRow[]): InvitationRow[] {
  return rows
    .filter((row) => row.name.trim() || row.email.trim())
    .map((row) => ({
      ...row,
      name: row.name.trim(),
      email: row.email.trim().toLowerCase(),
    }));
}

export function invitationsError(rows: InvitationRow[]): string | null {
  if (rows.length === 0) return "Add a colleague, or skip this step.";
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.name) return `Give ${row.email} a name.`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
      return `${row.name} needs a valid email address.`;
    }
    if (seen.has(row.email)) return `${row.email} is in the list twice.`;
    seen.add(row.email);
  }
  return null;
}

export const MODEL_PROVIDERS: {
  value: Schemas["ModelProvider"];
  label: string;
  detail: string;
}[] = [
  { value: "anthropic", label: "Anthropic", detail: "Claude models" },
  { value: "openai", label: "OpenAI", detail: "GPT models" },
  { value: "google", label: "Google", detail: "Gemini models" },
  { value: "mistral", label: "Mistral", detail: "Mistral models" },
  { value: "ollama", label: "Ollama", detail: "Your own server" },
];

export const providerLabel = (value: string | null): string =>
  MODEL_PROVIDERS.find((provider) => provider.value === value)?.label ??
  value ??
  "";

export function modelKeyError(
  request: Schemas["ModelKeyStepRequest"],
): string | null {
  if (request.provider === "ollama") {
    return /^https?:\/\/\S+$/.test(request.baseUrl ?? "")
      ? null
      : "Enter the server's URL, starting with http:// or https://.";
  }
  return (request.apiKey ?? "").length >= 8
    ? null
    : "Enter the provider's API key.";
}

/** The project step's repository choice: none, one of the organization's, or `NEW_REPOSITORY`. */
export type KitRepository =
  | { repositoryId: string | null; newRepository: null }
  | {
      repositoryId: null;
      newRepository: { name: string; private: boolean };
    };

/**
 * The kit's repository as Initium takes it (`starterKit.repositoryId` or
 * `newRepository`), or what's wrong with the new one's name.
 */
export function kitRepositoryFrom(
  choice: string,
  newChoice: string,
  name: string,
  isPrivate: boolean,
): KitRepository | { error: string } {
  if (choice !== newChoice) {
    return { repositoryId: choice || null, newRepository: null };
  }
  const trimmed = name.trim();
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(trimmed)) {
    return {
      error:
        "The new repository's name needs 1 to 100 letters, digits, dots, dashes or underscores.",
    };
  }
  return {
    repositoryId: null,
    newRepository: { name: trimmed, private: isPrivate },
  };
}

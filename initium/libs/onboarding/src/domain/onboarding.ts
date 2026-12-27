/**
 * The onboarding's rules, as plain data and functions (no Nest, TypeORM or
 * HTTP): which steps there are, what each records as it goes, what may
 * happen in which state, and how a request becomes a step's plan.
 * `OnboardingService` performs the calls to Polis and Pylon around them.
 */

export type StepStatus = 'pending' | 'in_progress' | 'done' | 'skipped';
export type OnboardingStatus = 'in_progress' | 'completed' | 'abandoned';
export type InvitationRole = 'admin' | 'member' | 'viewer';
export type ModelProvider =
  'anthropic' | 'openai' | 'google' | 'mistral' | 'ollama';

/**
 * In the order they're offered: the model key before the project, so the
 * agents a starter kit makes (and its setup task) have a key when they run,
 * and GitHub too, so a kit's project can have a repository.
 */
export const STEPS = [
  'organization',
  'structure',
  'modelKey',
  'github',
  'project',
  'invitations',
] as const;
export type Step = (typeof STEPS)[number];
export type SkippableStep = Exclude<Step, 'organization'>;

export interface DepartmentItem {
  key: string;
  name: string;
  slug: string;
  description: string;
  departmentId: string | null;
}

export interface TeamItem {
  key: string;
  name: string;
  slug: string;
  description: string;
  departmentKeys: string[];
  teamId: string | null;
}

export interface InvitationItem {
  name: string;
  email: string;
  role: InvitationRole;
  departmentKeys: string[];
  personId: string | null;
  invitationId: string | null;
  membershipId: string | null;
  outcome: 'pending' | 'member' | 'invited';
}

/** What each step planned and what it created so far (stored as `jsonb`). */
export interface OnboardingSteps {
  organization: {
    status: StepStatus;
    organizationId: string | null;
    name: string | null;
    slug: string | null;
  };
  structure: {
    status: StepStatus;
    departments: DepartmentItem[];
    teams: TeamItem[];
  };
  project: {
    status: StepStatus;
    projectId: string | null;
    name: string | null;
    slug: string | null;
    description: string;
    departmentKey: string | null;
    /** The kit it's made from, with Archeion's plan and its application; null for an empty project (and in rows made before kits). */
    starterKit?: ProjectStarterKit | null;
  };
  modelKey: { status: StepStatus; provider: ModelProvider | null };
  /** The GitHub installation chosen (Proxenos's); absent in rows made before it. */
  github: GitHubStep;
  invitations: { status: StepStatus; invitations: InvitationItem[] };
}

export interface GitHubStep {
  status: StepStatus;
  installationId: string | null;
  /** The GitHub account's login. */
  account: string | null;
  /** `Organization` can have new repositories made by the app. */
  accountType: 'Organization' | 'User' | null;
}

/** A starter kit's repository: an existing one, or one Proxenos creates. */
export interface KitRepositoryAsked {
  repositoryId?: string | null;
  newRepository?: {
    name: string;
    description?: string;
    private?: boolean;
  } | null;
}

/** A project step's starter kit: what was asked for, and what applied it. */
export interface ProjectStarterKit {
  versionId: string;
  /** The kit's parameters as given (an object; `object` keeps TypeORM's types happy). */
  parameters: object;
  /** The setup agent asked for (its model), or null. */
  setupAgent?: object | null;
  planId: string | null;
  planApplicationId: string | null;
  /** The service account and task of a kit that writes files. */
  serviceAccountId?: string | null;
  setupTaskId?: string | null;
  /** The repository asked for (`repositoryId`, `newRepository`), and the one linked. */
  repositoryId?: string | null;
  newRepository?: KitRepositoryAsked['newRepository'];
  linkedRepositoryId?: string | null;
}

type KitAsked = Pick<
  ProjectStarterKit,
  'versionId' | 'parameters' | 'setupAgent' | 'repositoryId' | 'newRepository'
>;

/** Whether two requests ask for the same kit (or both for none). */
export function sameKit(
  a: KitAsked | null | undefined,
  b: KitAsked | null | undefined,
): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.versionId === b.versionId &&
    canonicalJson(a.parameters) === canonicalJson(b.parameters) &&
    canonicalJson(a.setupAgent ?? null) ===
      canonicalJson(b.setupAgent ?? null) &&
    (a.repositoryId ?? null) === (b.repositoryId ?? null) &&
    canonicalJson(a.newRepository ?? null) ===
      canonicalJson(b.newRepository ?? null)
  );
}

/** JSON with every object's keys sorted, for comparing and hashing. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function newSteps(): OnboardingSteps {
  return {
    organization: {
      status: 'pending',
      organizationId: null,
      name: null,
      slug: null,
    },
    structure: { status: 'pending', departments: [], teams: [] },
    project: {
      status: 'pending',
      projectId: null,
      name: null,
      slug: null,
      description: '',
      departmentKey: null,
      starterKit: null,
    },
    modelKey: { status: 'pending', provider: null },
    github: newGitHubStep(),
    invitations: { status: 'pending', invitations: [] },
  };
}

const newGitHubStep = (): GitHubStep => ({
  status: 'pending',
  installationId: null,
  account: null,
  accountType: null,
});

/**
 * A row's steps with the ones added since it was made: an onboarding begun
 * before the GitHub step offers it while it's open, and shows it skipped
 * once it's over.
 */
export function withAddedSteps(
  steps: OnboardingSteps,
  status: OnboardingStatus,
): OnboardingSteps {
  if (steps.github) return steps;
  return {
    ...steps,
    github: {
      ...newGitHubStep(),
      status: status === 'in_progress' ? 'pending' : 'skipped',
    },
  };
}

/** The first step still to do (in progress first, then pending), in order. */
export function nextStep(steps: OnboardingSteps): Step | null {
  return (
    STEPS.find((step) => steps[step].status === 'in_progress') ??
    STEPS.find((step) => steps[step].status === 'pending') ??
    null
  );
}

export type OnboardingRuleCode =
  | 'ONBOARDING_CLOSED'
  | 'INVALID_TRANSITION'
  | 'ORGANIZATION_REQUIRED'
  | 'STEP_DONE'
  | 'STEP_IN_PROGRESS'
  | 'STEP_PLAN_CHANGED';

/** A rule of the onboarding was broken (409 with its code). */
export class OnboardingRuleError extends Error {
  constructor(
    message: string,
    readonly code: OnboardingRuleCode,
  ) {
    super(message);
    this.name = 'OnboardingRuleError';
  }
}

/** A request that names something it can't (400, pointing at the field). */
export class PlanError extends Error {
  constructor(
    readonly pointer: string,
    message: string,
  ) {
    super(message);
    this.name = 'PlanError';
  }
}

export function assertOpen(status: OnboardingStatus): void {
  if (status !== 'in_progress') {
    throw new OnboardingRuleError(
      `The onboarding is ${status}; start a new one to change anything.`,
      'ONBOARDING_CLOSED',
    );
  }
}

/**
 * Whether a step may start or resume with this plan: the organization first;
 * a done or skipped step is over; a step in progress takes only the plan it
 * started with. Returns false when the step is done and the request is the
 * same (an idempotent retry), true when there's work to do.
 */
export function mayRun(
  steps: OnboardingSteps,
  step: Step,
  samePlan: boolean,
): boolean {
  if (step !== 'organization' && steps.organization.status !== 'done') {
    throw new OnboardingRuleError(
      'Create the organization first.',
      'ORGANIZATION_REQUIRED',
    );
  }
  const status = steps[step].status;
  if (status === 'skipped') {
    throw new OnboardingRuleError(`The ${step} step was skipped.`, 'STEP_DONE');
  }
  if (status === 'done') {
    // The model key and the installation may be replaced; anything else done is only repeated.
    if (step === 'modelKey' || step === 'github') return true;
    if (samePlan) return false;
    throw new OnboardingRuleError(`The ${step} step is done.`, 'STEP_DONE');
  }
  if (status === 'in_progress' && !samePlan) {
    throw new OnboardingRuleError(
      `The ${step} step is half done: send the request it started with again to finish it.`,
      'STEP_PLAN_CHANGED',
    );
  }
  return true;
}

/** Skips a step that hasn't started; skipping a skipped one changes nothing. */
export function skip(steps: OnboardingSteps, step: SkippableStep): boolean {
  const status = steps[step].status;
  if (status === 'skipped') return false;
  if (status === 'done') {
    throw new OnboardingRuleError(`The ${step} step is done.`, 'STEP_DONE');
  }
  if (status === 'in_progress') {
    throw new OnboardingRuleError(
      `The ${step} step is half done: finish it first.`,
      'STEP_IN_PROGRESS',
    );
  }
  steps[step].status = 'skipped';
  return true;
}

/** Completing: the organization exists, nothing is half done; the rest is skipped. */
export function complete(steps: OnboardingSteps): Step[] {
  if (steps.organization.status !== 'done') {
    throw new OnboardingRuleError(
      'Create the organization first.',
      'ORGANIZATION_REQUIRED',
    );
  }
  const halfDone = STEPS.find((step) => steps[step].status === 'in_progress');
  if (halfDone) {
    throw new OnboardingRuleError(
      `The ${halfDone} step is half done: finish it first.`,
      'STEP_IN_PROGRESS',
    );
  }
  const skipped = STEPS.filter((step) => steps[step].status === 'pending');
  for (const step of skipped) steps[step].status = 'skipped';
  return skipped;
}

export function assertMayAbandon(status: OnboardingStatus): boolean {
  if (status === 'abandoned') return false;
  if (status === 'completed') {
    throw new OnboardingRuleError(
      'A completed onboarding can’t be abandoned.',
      'INVALID_TRANSITION',
    );
  }
  return true;
}

// ---------- plans ----------

/**
 * A name made into a Polis slug (`^[a-z0-9]+(-[a-z0-9]+)*$`, 3 to 63
 * characters), or null when it makes none that long (give a slug then).
 */
export function slugify(name: string): string | null {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '');
  return slug.length >= 3 ? slug : null;
}

function slugOf(
  item: { name: string; slug?: string },
  pointer: string,
): string {
  const slug = item.slug ?? slugify(item.name);
  if (!slug) {
    throw new PlanError(
      `${pointer}/slug`,
      'The name doesn’t make a slug of 3 characters or more: give one.',
    );
  }
  return slug;
}

export interface StructureRequest {
  departments: {
    key: string;
    name: string;
    slug?: string;
    description?: string;
  }[];
  teams: {
    key: string;
    name: string;
    slug?: string;
    description?: string;
    departmentKeys?: string[];
  }[];
}

/** The structure step's plan: keys unique, slugs unique, teams in known departments. */
export function structurePlan(request: StructureRequest): {
  departments: DepartmentItem[];
  teams: TeamItem[];
} {
  const departments = request.departments.map((d, index) => ({
    key: d.key,
    name: d.name.trim(),
    slug: slugOf(d, `/departments/${index}`),
    description: d.description ?? '',
    departmentId: null,
  }));
  const teams = request.teams.map((t, index) => ({
    key: t.key,
    name: t.name.trim(),
    slug: slugOf(t, `/teams/${index}`),
    description: t.description ?? '',
    departmentKeys: [...new Set(t.departmentKeys ?? [])],
    teamId: null,
  }));
  assertUnique(departments, 'departments', 'key');
  assertUnique(departments, 'departments', 'slug');
  assertUnique(teams, 'teams', 'key');
  assertUnique(teams, 'teams', 'slug');
  const keys = new Set(departments.map((d) => d.key));
  teams.forEach((team, index) => {
    const unknown = team.departmentKeys.findIndex((key) => !keys.has(key));
    if (unknown >= 0) {
      throw new PlanError(
        `/teams/${index}/departmentKeys/${unknown}`,
        `No department with the key "${team.departmentKeys[unknown]}" in this request.`,
      );
    }
  });
  return { departments, teams };
}

/** The keys of the structure step's departments, once it's done. */
export function departmentKeys(steps: OnboardingSteps): Set<string> {
  return steps.structure.status === 'done'
    ? new Set(steps.structure.departments.map((d) => d.key))
    : new Set();
}

export function assertDepartmentKeys(
  steps: OnboardingSteps,
  keys: readonly string[],
  pointer: (index: number) => string,
): void {
  const known = departmentKeys(steps);
  keys.forEach((key, index) => {
    if (!known.has(key)) {
      throw new PlanError(
        pointer(index),
        steps.structure.status === 'done'
          ? `No department with the key "${key}" in the structure step.`
          : 'Departments come from the structure step, which isn’t done.',
      );
    }
  });
}

export interface InvitationRequest {
  name: string;
  email: string;
  role: InvitationRole;
  departmentKeys?: string[];
}

/** The invitations step's plan: email addresses in lowercase and unique, departments known. */
export function invitationsPlan(
  steps: OnboardingSteps,
  request: readonly InvitationRequest[],
): InvitationItem[] {
  const invitations = request.map((i) => ({
    name: i.name.trim(),
    email: i.email.trim().toLowerCase(),
    role: i.role,
    departmentKeys: [...new Set(i.departmentKeys ?? [])],
    personId: null,
    invitationId: null,
    membershipId: null,
    outcome: 'pending' as const,
  }));
  assertUnique(invitations, 'invitations', 'email');
  invitations.forEach((invitation, index) =>
    assertDepartmentKeys(
      steps,
      invitation.departmentKeys,
      (key) => `/invitations/${index}/departmentKeys/${key}`,
    ),
  );
  return invitations;
}

/** The department IDs for keys of the structure step (which is done). */
export function departmentIds(
  steps: OnboardingSteps,
  keys: readonly string[],
): string[] {
  return keys.map((key) => {
    const id = steps.structure.departments.find(
      (d) => d.key === key,
    )?.departmentId;
    if (!id) throw new Error(`Department ${key} has no ID`);
    return id;
  });
}

/** Whether two plans are the same, ignoring what was created since. */
export function samePlan<T extends object>(
  stored: readonly T[],
  planned: readonly T[],
  progress: readonly (keyof T)[],
): boolean {
  const strip = (items: readonly T[]) =>
    JSON.stringify(
      items.map((item) =>
        Object.fromEntries(
          Object.entries(item).filter(
            ([key]) => !progress.includes(key as keyof T),
          ),
        ),
      ),
    );
  return strip(stored) === strip(planned);
}

function assertUnique<T>(
  items: readonly T[],
  field: string,
  property: keyof T & string,
): void {
  const seen = new Set<unknown>();
  items.forEach((item, index) => {
    const value = item[property];
    if (seen.has(value)) {
      throw new PlanError(
        `/${field}/${index}/${property}`,
        `Another item of ${field} has the same ${property}.`,
      );
    }
    seen.add(value);
  });
}

/**
 * Whether a new plan keeps everything a half-done step created (an item with
 * its ID, matched by `key`, unchanged), so the rest may change: a slug Polis
 * refused can be corrected without undoing what exists.
 */
export function keepsCreated<T extends object>(
  stored: readonly T[],
  planned: readonly T[],
  key: keyof T,
  id: keyof T,
): boolean {
  return stored
    .filter((item) => item[id] !== null)
    .every((item) => {
      const match = planned.find((p) => p[key] === item[key]);
      return match !== undefined && samePlan([item], [match], [id]);
    });
}

/** The new plan, with the IDs of what the stored plan already created. */
export function withCreated<T extends object>(
  stored: readonly T[],
  planned: readonly T[],
  key: keyof T,
  progress: readonly (keyof T)[],
): T[] {
  return planned.map((item) => {
    const before = stored.find((s) => s[key] === item[key]);
    if (!before) return item;
    const kept = Object.fromEntries(progress.map((p) => [p, before[p]]));
    return { ...item, ...kept };
  });
}

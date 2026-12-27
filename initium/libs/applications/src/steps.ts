import type { ProvisioningPlan } from './plan-gateway.js';

/** What an application does at one step, and how far it got. */
export interface StepRecord {
  key: string;
  service:
    | 'polis'
    | 'agora'
    | 'hephaestus'
    | 'proxenos'
    | 'kairos'
    | 'ergon'
    | 'themis'
    | 'episteme';
  type: string;
  /** The plan's request, `$ref:steps.<key>.id` still in it. */
  request: Record<string, unknown>;
  /** A project-scoped step's project: an ID or a reference. */
  projectId: string | null;
  status: 'pending' | 'done' | 'failed';
  resourceId: string | null;
  /**
   * The first version of an agent, council, workflow or policy set, once
   * made (before it's published); a later step refers to it as
   * `$ref:steps.<key>.versionId`.
   */
  versionId: string | null;
  error: { status: number; code: string; detail: string } | null;
}

/** What applying a plan needs that it doesn't have (`APPLICATION_INVALID`). */
export class ApplicationPlanError extends Error {}

const REF = /^\$ref:steps\.([^.]+(?:\.[^.]+)*)\.id$/;
/** Any field of another step's result: `$ref:steps.<key>.<field>`. */
const FIELD_REF = /^\$ref:steps\.(.+)\.([A-Za-z][A-Za-z0-9_]*)$/;
const APPLIED: Record<string, string[]> = {
  polis: ['department', 'team', 'project'],
  agora: ['agent', 'skill', 'council'],
  hephaestus: ['task', 'task-template'],
  kairos: ['automation', 'workflow'],
  ergon: ['work-template'],
  themis: ['policy-set'],
  episteme: ['resource'],
};

/** The step a value refers to, or null. */
export function referencedStep(value: unknown): string | null {
  return typeof value === 'string' ? (REF.exec(value)?.[1] ?? null) : null;
}

/** The plan's project: the setup task's, the plan's own, or its only project step. */
export function planProject(plan: ProvisioningPlan): string | null {
  const setup = plan.steps.find(
    (step) => step.service === 'hephaestus' && step.type === 'task',
  );
  if (setup?.projectId) return setup.projectId;
  if (plan.projectId) return plan.projectId;
  const projects = plan.steps.filter(
    (step) => step.service === 'polis' && step.type === 'project',
  );
  return projects.length === 1 ? `$ref:steps.${projects[0].key}.id` : null;
}

/** The role the setup task's service account gets in the project. */
export const SETUP_PROJECT_ROLE = 'editor';

/** The step creating `newRepository` on GitHub, through Proxenos. */
export const NEW_REPOSITORY_KEY = 'newRepository';

/** A repository for the plan's project that Proxenos creates. */
export interface NewRepository {
  installationId: string;
  name: string;
  description?: string;
  private?: boolean;
}

/**
 * A plan's steps as an application applies them: every resource step; with
 * a setup task, an `access` step right after the plan's project (first, for
 * an existing project) giving its service account `editor` there, since a
 * task token needs a role in the task's project; and with `repositoryId` a
 * `repository` step after that, which the setup task then works in. With
 * `newRepository` instead, a `newRepository` step (Proxenos creating it on
 * GitHub) comes first and the `repository` step links what it made.
 */
export function applicationSteps(
  plan: ProvisioningPlan,
  options: {
    serviceAccountId?: string;
    repositoryId?: string;
    newRepository?: NewRepository;
  },
): StepRecord[] {
  const record = (
    step: Pick<
      StepRecord,
      'key' | 'service' | 'type' | 'request' | 'projectId'
    >,
  ): StepRecord => ({
    ...step,
    status: 'pending',
    resourceId: null,
    versionId: null,
    error: null,
  });
  const steps: StepRecord[] = [];
  for (const step of plan.steps) {
    if (!APPLIED[step.service]?.includes(step.type)) {
      throw new ApplicationPlanError(
        `Initium can't apply ${step.service} ${step.type} steps (${step.key}).`,
      );
    }
    steps.push(
      record({
        key: step.key,
        service: step.service as StepRecord['service'],
        type: step.type,
        request: step.request,
        projectId: step.projectId,
      }),
    );
  }
  const setup = steps.find(
    (step) => step.service === 'hephaestus' && step.type === 'task',
  );
  if (setup && !options.serviceAccountId) {
    throw new ApplicationPlanError(
      'The plan has a setup task: name the service account it runs as (serviceAccountId).',
    );
  }
  const project = planProject(plan);
  /** Where a step right after the plan's project goes. */
  const afterProject = () => {
    const after = referencedStep(project);
    return after ? steps.findIndex((step) => step.key === after) + 1 : 0;
  };
  const reserved = (key: string, what: string) => {
    if (steps.some((step) => step.key === key)) {
      throw new ApplicationPlanError(
        `The plan has a step called ${key}, the ${what}’s key.`,
      );
    }
  };
  if (setup) {
    setup.request = {
      ...setup.request,
      serviceAccountId: options.serviceAccountId,
    };
    reserved('access', 'service account’s project role');
    steps.splice(
      afterProject(),
      0,
      record({
        key: 'access',
        service: 'polis',
        type: 'project-role',
        request: {
          subjectType: 'service_account',
          subject: options.serviceAccountId,
          role: SETUP_PROJECT_ROLE,
        },
        projectId: setup.projectId,
      }),
    );
  }
  if (options.repositoryId || options.newRepository) {
    if (!project) {
      throw new ApplicationPlanError(
        'The plan makes no project and names none: there is nothing to link the repository to.',
      );
    }
    reserved('repository', 'repository link');
    const at = afterProject() + (setup ? 1 : 0);
    const link = record({
      key: 'repository',
      service: 'proxenos',
      type: 'repository-link',
      request: {
        repositoryId: options.newRepository
          ? `$ref:steps.${NEW_REPOSITORY_KEY}.id`
          : options.repositoryId,
      },
      projectId: project,
    });
    if (options.newRepository) {
      reserved(NEW_REPOSITORY_KEY, 'new repository');
      steps.splice(
        at,
        0,
        record({
          key: NEW_REPOSITORY_KEY,
          service: 'proxenos',
          type: 'repository',
          request: { ...options.newRepository },
          projectId: null,
        }),
        link,
      );
    } else {
      steps.splice(at, 0, link);
    }
    if (setup) {
      setup.request = {
        ...setup.request,
        repository: { linkId: '$ref:steps.repository.id' },
      };
    }
  }
  return steps;
}

/**
 * Where a step's result is kept for `filled`: its ID under its key, any
 * other field (a skill's `name`) under `<key>.<field>`.
 */
export const resultKey = (key: string, field = 'id'): string =>
  field === 'id' ? key : `${key}.${field}`;

/**
 * A step's request with every reference filled in from the steps done:
 * `$ref:steps.<key>.id` with its resource's ID, another field (a skill
 * step's `name`) with what was recorded for it.
 */
export function filled<T>(value: T, results: ReadonlyMap<string, string>): T {
  const match = typeof value === 'string' ? FIELD_REF.exec(value) : null;
  if (match) {
    const [, key, field] = match;
    const result = results.get(resultKey(key, field));
    if (result === undefined) {
      throw new Error(
        results.has(key)
          ? `Step ${key} has no ${field} to refer to.`
          : `Step ${key} isn't done: it's referenced before it.`,
      );
    }
    return result as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => filled(item, results)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, filled(v, results)]),
    ) as T;
  }
  return value;
}

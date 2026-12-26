import type { ProvisioningPlan } from './plan-gateway.js';

/** What an application does at one step, and how far it got. */
export interface StepRecord {
  key: string;
  service: 'polis' | 'agora' | 'hephaestus' | 'proxenos';
  type: string;
  /** The plan's request, `$ref:steps.<key>.id` still in it. */
  request: Record<string, unknown>;
  /** A project-scoped step's project: an ID or a reference. */
  projectId: string | null;
  status: 'pending' | 'done' | 'failed';
  resourceId: string | null;
  /** An agent's first version, once made (before it's published). */
  versionId: string | null;
  error: { status: number; code: string; detail: string } | null;
}

/** What applying a plan needs that it doesn't have (`APPLICATION_INVALID`). */
export class ApplicationPlanError extends Error {}

const REF = /^\$ref:steps\.([^.]+(?:\.[^.]+)*)\.id$/;
const APPLIED: Record<string, string[]> = {
  polis: ['department', 'team', 'project'],
  agora: ['agent'],
  hephaestus: ['task'],
};

/** The step a value refers to, or null. */
export function referencedStep(value: unknown): string | null {
  return typeof value === 'string' ? (REF.exec(value)?.[1] ?? null) : null;
}

/** The plan's project: the setup task's, the plan's own, or its only project step. */
export function planProject(plan: ProvisioningPlan): string | null {
  const setup = plan.steps.find((step) => step.service === 'hephaestus');
  if (setup?.projectId) return setup.projectId;
  if (plan.projectId) return plan.projectId;
  const projects = plan.steps.filter(
    (step) => step.service === 'polis' && step.type === 'project',
  );
  return projects.length === 1 ? `$ref:steps.${projects[0].key}.id` : null;
}

/**
 * A plan's steps as an application applies them: every resource step, and
 * with `repositoryId` a `repository` step right after the plan's project
 * (first, for an existing project), which the setup task then works in.
 */
export function applicationSteps(
  plan: ProvisioningPlan,
  options: { serviceAccountId?: string; repositoryId?: string },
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
  const setup = steps.find((step) => step.service === 'hephaestus');
  if (setup && !options.serviceAccountId) {
    throw new ApplicationPlanError(
      'The plan has a setup task: name the service account it runs as (serviceAccountId).',
    );
  }
  if (setup) {
    setup.request = {
      ...setup.request,
      serviceAccountId: options.serviceAccountId,
    };
  }
  if (options.repositoryId) {
    const project = planProject(plan);
    if (!project) {
      throw new ApplicationPlanError(
        'The plan makes no project and names none: there is nothing to link the repository to.',
      );
    }
    if (steps.some((step) => step.key === 'repository')) {
      throw new ApplicationPlanError(
        'The plan has a step called repository, the repository link’s key.',
      );
    }
    const after = referencedStep(project);
    const at = after ? steps.findIndex((step) => step.key === after) + 1 : 0;
    steps.splice(
      at,
      0,
      record({
        key: 'repository',
        service: 'proxenos',
        type: 'repository-link',
        request: { repositoryId: options.repositoryId },
        projectId: project,
      }),
    );
    if (setup) {
      setup.request = {
        ...setup.request,
        repository: { linkId: '$ref:steps.repository.id' },
      };
    }
  }
  return steps;
}

/** A step's request with every reference filled in from the steps done. */
export function filled<T>(value: T, results: ReadonlyMap<string, string>): T {
  const key = referencedStep(value);
  if (key !== null) {
    const id = results.get(key);
    if (!id) {
      throw new Error(`Step ${key} isn't done: it's referenced before it.`);
    }
    return id as T;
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

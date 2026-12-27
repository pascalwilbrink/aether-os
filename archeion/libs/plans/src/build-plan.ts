import { inPlanProject, type ApiTypes } from '@archeion/core';
import type { Composition } from '@archeion/composition';
import type { PackageProblem } from '@archeion/packages';

/** A step's result, as another step's request refers to it. */
export const stepRef = (key: string): string => `$ref:steps.${key}.id`;

/** What the person asked for, beside the root and its parameters. */
export interface PlanTarget {
  projectId?: string;
  project?: ApiTypes.CreateProvisioningPlanRequest['project'];
  setupAgentId?: string;
  /** A new agent for the setup task: its create request, rendered. */
  setupAgent?: SetupAgent;
}

/** The plan's own setup agent: one Agora agent from a template. */
export interface SetupAgent {
  /** `<name>@<version>` of the template it came from. */
  origin: string;
  request: Record<string, unknown>;
}

/** The step a plan's own setup agent is made in. */
export const SETUP_AGENT_KEY = 'setupAgent';

/** The plan's root: what the setup task scaffolds. */
export interface PlanRoot {
  versionId: string;
  name: string;
  version: string;
  displayName: string | null;
  status: ApiTypes.VersionStatus;
}

/** The root's `spec.setup`, its title and instructions rendered. */
export interface RenderedSetup {
  title: string;
  instructions: string;
  agent: string | null;
}

export type PlanSteps =
  | { steps: ApiTypes.PlanStep[]; files: ApiTypes.PlanFile[] }
  | { problems: PackageProblem[] };

/** Archeion's own instructions, for a root without `spec.setup`. */
export function defaultInstructions(root: PlanRoot): string {
  return [
    `The files of ${root.displayName ?? root.name} (${root.name}@${root.version}) are already written for you.`,
    'Install what they need, make the project build and its checks pass, and change no more than that needs.',
  ].join(' ');
}

/**
 * A composition turned into a provisioning plan's steps, in the order they
 * can be applied (`../../docs/archeion.md`, Provisioning plans): a new
 * project first when asked for, then the composition's resources (already
 * ordered by their references; those belonging to a project, such as
 * Kairos's automations, in the plan's), then, when it makes files, the
 * setup task: Hephaestus scaffolds the root version in the project and the
 * agent builds on it. Every problem at once (`PLAN_INVALID`).
 */
export function buildPlan(
  composition: Composition,
  root: PlanRoot,
  parameters: Record<string, unknown>,
  setup: RenderedSetup | null,
  target: PlanTarget,
): PlanSteps {
  const problems: PackageProblem[] = [];
  const resources = composition.resources;
  const keys = new Set(resources.map((resource) => resource.key));
  const steps: ApiTypes.PlanStep[] = [];
  const projects = resources.filter(
    (resource) => resource.service === 'polis' && resource.type === 'project',
  );
  /** The plan's project, for what's made in one; a problem without one. */
  let planProject: string | null | undefined;
  const projectFor = (what: string): string | null => {
    if (planProject !== undefined) return planProject;
    planProject = target.projectId
      ? target.projectId
      : target.project
        ? stepRef('project')
        : projects.length === 1
          ? stepRef(projects[0].key)
          : null;
    if (!planProject) {
      problems.push({
        path: 'projectId',
        message:
          projects.length === 0
            ? `${what} belong in a project: name one (projectId) or make one (project).`
            : `The composition makes ${projects.length} projects (${projects.map((p) => p.key).join(', ')}): name the one ${what.toLowerCase()} go in (projectId) or make one (project).`,
      });
    }
    return planProject;
  };
  const referenced = (ids: (string | null)[]) =>
    ids
      .filter((id): id is string => !!id && id.startsWith('$ref:steps.'))
      .map((id) => id.slice('$ref:steps.'.length, -'.id'.length));

  if (target.project) {
    if (keys.has('project')) {
      problems.push({
        path: 'project',
        message:
          'The composition makes a step called project already: leave project out (it makes the project), or name an existing one (projectId).',
      });
    }
    steps.push({
      key: 'project',
      origin: '',
      service: 'polis',
      type: 'project',
      request: {
        name: target.project.name,
        slug: target.project.slug,
        description: target.project.description ?? '',
        ...(target.project.departmentId
          ? { departmentId: target.project.departmentId }
          : {}),
      },
      dependsOn: [],
      projectId: null,
    });
  }
  for (const resource of resources) {
    const inProject = inPlanProject(
      resource.service,
      resource.type,
      resource.request,
    );
    const projectId = inProject
      ? projectFor(`${resource.service} ${resource.type}s`)
      : null;
    steps.push({
      key: resource.key,
      origin: resource.origin,
      service: resource.service,
      type: resource.type,
      request: resource.request,
      dependsOn: [
        ...new Set([...referenced([projectId]), ...resource.dependsOn]),
      ],
      projectId,
    });
  }

  const files: ApiTypes.PlanFile[] = [];
  if (composition.files.length > 0) {
    if (root.status === 'draft') {
      problems.push({
        path: 'source',
        message: `${root.name}@${root.version} is a draft: its files are written by a task, whose scaffold is a published version. Publish it first.`,
      });
    }
    if (keys.has('setup')) {
      problems.push({
        path: 'setup',
        message:
          'The composition makes a step called setup, the key of the setup task.',
      });
    }
    const projectId = projectFor('Files');
    let agentId: string | null = null;
    if (setup?.agent) {
      const agent = resources.find((resource) => resource.key === setup.agent);
      if (!agent || agent.service !== 'agora' || agent.type !== 'agent') {
        problems.push({
          path: 'archeion.yaml#spec.setup.agent',
          message: `${setup.agent} makes no Agora agent in this composition (left out by its when, or not an agent template).`,
        });
      } else {
        agentId = stepRef(agent.key);
      }
    } else if (target.setupAgentId) {
      agentId = target.setupAgentId;
    } else if (target.setupAgent) {
      if (keys.has(SETUP_AGENT_KEY)) {
        problems.push({
          path: 'setupAgent',
          message: `The composition makes a step called ${SETUP_AGENT_KEY}, the key of the setup agent's.`,
        });
      }
      steps.push({
        key: SETUP_AGENT_KEY,
        origin: target.setupAgent.origin,
        service: 'agora',
        type: 'agent',
        request: target.setupAgent.request,
        dependsOn: [],
        projectId: null,
      });
      agentId = stepRef(SETUP_AGENT_KEY);
    } else {
      problems.push({
        path: 'setupAgentId',
        message:
          'An agent runs the setup task: the root names none (spec.setup.agent), so choose one (setupAgentId) or have the plan make one (setupAgent).',
      });
    }
    if (setup?.agent && target.setupAgent) {
      problems.push({
        path: 'setupAgent',
        message: `The root's setup task runs its own agent (${setup.agent}): leave setupAgent out.`,
      });
    }
    if (projectId && agentId) {
      const dependsOn = referenced([projectId, agentId]);
      steps.push({
        key: 'setup',
        origin: '',
        service: 'hephaestus',
        type: 'task',
        request: {
          title: setup?.title || `Set up ${root.displayName ?? root.name}`,
          description: setup?.instructions.trim() || defaultInstructions(root),
          agentId,
          scaffold: {
            templateVersionId: root.versionId,
            parameters,
            inputsSha256: composition.inputsSha256,
          },
        },
        dependsOn,
        projectId,
      });
    }
    for (const file of composition.files) {
      files.push({
        path: file.path,
        origin: file.origin,
        sizeBytes: file.bytes.byteLength,
        sha256: file.sha256,
        conflicts: file.conflicts,
      });
    }
  }

  if (composition.files.length === 0 && target.setupAgent) {
    problems.push({
      path: 'setupAgent',
      message:
        'The plan writes no files, so it has no setup task to make an agent for: leave setupAgent out.',
    });
  }

  return problems.length > 0 ? { problems } : { steps: inOrder(steps), files };
}

/**
 * The steps in an order they can be applied: each after the steps it
 * depends on, otherwise as they came (a resource in a project the
 * composition makes after it moves behind that project).
 */
export function inOrder(steps: ApiTypes.PlanStep[]): ApiTypes.PlanStep[] {
  const keys = new Set(steps.map((step) => step.key));
  const placed = new Set<string>();
  const ordered: ApiTypes.PlanStep[] = [];
  const waiting = [...steps];
  while (waiting.length > 0) {
    const next = waiting.findIndex((step) =>
      step.dependsOn.every((key) => placed.has(key) || !keys.has(key)),
    );
    // The composition refuses cycles, so there's always one ready; keep the
    // rest as they are if not.
    if (next === -1) return [...ordered, ...waiting];
    const [step] = waiting.splice(next, 1);
    placed.add(step.key);
    ordered.push(step);
  }
  return ordered;
}

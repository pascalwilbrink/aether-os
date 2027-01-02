import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  runAsPrincipal,
  Transactional,
  type ApiTypes,
  type Env,
  type Principal,
} from '@hephaestus/core';
import { TasksService } from '@hephaestus/tasks';
import { TemplatedTasksService } from '@hephaestus/templates';

import { ArtifactEntity, type TaskPlanContent } from './artifact.entity.js';
import { TaskPlanUnusableError } from './artifact.errors.js';
import {
  creationOrder,
  effectiveDependencies,
  groupKeys,
  MAX_PLAN_DEPTH,
  MAX_TREE_TASKS,
  planNesting,
  planProblems,
  type PlanInput,
} from './task-plans.js';

/**
 * Task plans (docs/tasks.md, Task plans): an agent splits its task into
 * subtasks by submitting a `task_plan` artifact. `check` says what's wrong
 * with one before it's recorded; once it's final (its execution completed,
 * or a reviewer approved it), `materialize` makes each entry a subtask of
 * the planning task, as Hephaestus itself, with the planning task's service
 * account and repository, and the planning task waits for them.
 */
@Injectable()
export class TaskPlansService {
  constructor(
    @InjectRepository(ArtifactEntity)
    private readonly artifacts: Repository<ArtifactEntity>,
    private readonly tasks: TasksService,
    private readonly templatedTasks: TemplatedTasksService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Every problem with a plan the task submits; empty when it can be made. */
  async check(
    organizationId: string,
    taskId: string,
    plan: PlanInput,
  ): Promise<string[]> {
    const context = await this.tasks.planningContext(organizationId, taskId);
    const problems = planProblems(plan, context.hasRepository);
    if (context.depth >= MAX_PLAN_DEPTH) {
      problems.push(
        `This task is ${context.depth} levels below its top-level task; tasks that deep can't plan. Do the work yourself.`,
      );
    }
    const deepest = context.depth + 1 + planNesting(plan.entries);
    if (context.depth < MAX_PLAN_DEPTH && deepest > MAX_PLAN_DEPTH) {
      problems.push(
        `The plan's deepest entries would be ${deepest} levels below the top-level task; at most ${MAX_PLAN_DEPTH} are allowed, so nest fewer groups.`,
      );
    }
    if (context.treeSize + plan.entries.length > MAX_TREE_TASKS) {
      problems.push(
        `The task tree has ${context.treeSize} tasks; at most ${MAX_TREE_TASKS} are allowed, so this plan can have at most ${Math.max(0, MAX_TREE_TASKS - context.treeSize)} entries.`,
      );
    }
    const agentIds = new Set(
      plan.entries.flatMap((entry) => (entry.agentId ? [entry.agentId] : [])),
    );
    for (const agentId of agentIds) {
      const problem = await this.tasks.agentProblem(organizationId, agentId);
      if (problem) {
        problems.push(`The agent ${agentId} can't run tasks: ${problem}`);
      }
    }
    for (const entry of plan.entries) {
      if (!entry.template) continue;
      const problem = await this.templatedTasks.problem(
        organizationId,
        context.projectId,
        entry.template,
      );
      if (problem) problems.push(`${entry.key}'s template: ${problem}`);
    }
    return problems;
  }

  /**
   * Makes the execution's final primary `task_plan` into subtasks and moves
   * the planning task to `waiting` (from `verifying` or `awaiting_review`).
   * False when the execution's outcome isn't a plan. Idempotent per entry
   * (`task-plan:<artifact>:<entry>`). A plan that can no longer be made
   * (an agent archived since it was checked) throws `TaskPlanUnusableError`
   * before anything is created, for the caller to fail the task; so does
   * anything else `TasksService.create` refuses, which it does for the first
   * entry already (the project, the planning task).
   */
  @Transactional()
  async materialize(
    organizationId: string,
    taskId: string,
    executionId: string,
  ): Promise<boolean> {
    const plan = await this.artifacts.findOneBy({
      organizationId,
      taskId,
      executionId,
      kind: 'task_plan',
      status: 'final',
      primary: true,
    });
    if (!plan) {
      return false;
    }
    const content = plan.body as TaskPlanContent;
    const context = await this.tasks.planningContext(organizationId, taskId);
    const groups = groupKeys(content.entries);
    const agentIds = new Set(
      content.entries
        .filter((entry) => !entry.template && !groups.has(entry.key))
        .map((entry) => entry.agentId ?? context.agentId),
    );
    for (const agentId of agentIds) {
      const problem = await this.tasks.agentProblem(organizationId, agentId);
      if (problem) {
        throw new TaskPlanUnusableError(
          `The plan's agent ${agentId} can't run tasks: ${problem}`,
        );
      }
    }
    const principal = hephaestusPrincipal(
      this.config.get('PISTIS_CLIENT_ID', { infer: true }),
      organizationId,
    );
    const dependencies = effectiveDependencies({
      ...content,
      milestones: content.milestones ?? [],
    });
    await runAsPrincipal(principal, async () => {
      const created = new Map<string, string>();
      for (const entry of creationOrder(
        content.entries,
        content.milestones ?? [],
      )) {
        const origin: ApiTypes.TaskOrigin = {
          kind: 'task-plan',
          planArtifactId: plan.id,
          entryKey: entry.key,
        };
        const idempotencyKey = `task-plan:${plan.id}:${entry.key}`;
        const group = groups.has(entry.key);
        // A group waits for nothing itself: its parts wait for what it
        // would have.
        const dependsOn = group
          ? []
          : dependencies.get(entry.key)!.map((key) => created.get(key)!);
        const parentTaskId =
          entry.parentKey != null ? created.get(entry.parentKey)! : taskId;
        // Its inputs are the subtasks of entries it waits for (docs/tasks.md,
        // Inputs from dependencies), created before it.
        const inputArtifacts = (entry.inputs ?? []).map((input) => ({
          taskId: created.get(input.entryKey)!,
          ...(input.deliverableKey
            ? { deliverableKey: input.deliverableKey }
            : {}),
        }));
        const { task } = entry.template
          ? await this.templatedTasks.create(
              organizationId,
              context.projectId,
              entry.template.templateId,
              {
                ...fromTemplate(entry, context, parentTaskId, dependsOn),
                ...(inputArtifacts.length > 0 ? { inputArtifacts } : {}),
              },
              idempotencyKey,
              { origin, inputFiles: entry.inputFiles },
            )
          : await this.tasks.create(
              organizationId,
              context.projectId,
              {
                ...subtaskOf(entry, context, parentTaskId, dependsOn),
                ...(inputArtifacts.length > 0 ? { inputArtifacts } : {}),
              },
              idempotencyKey,
              undefined,
              [],
              { origin, waiting: group },
            );
        created.set(entry.key, task.id);
      }
    });
    await this.tasks.transition(
      organizationId,
      taskId,
      'wait-for-subtasks',
      null,
      {
        reason: 'plan-created',
        plan: {
          artifactId: plan.id,
          outcomeEntryKey: content.outcomeEntryKey,
        },
      },
    );
    return true;
  }
}

type PlanningContext = Awaited<ReturnType<TasksService['planningContext']>>;

/** An entry as a subtask of the planning task, or of its group. */
function subtaskOf(
  entry: ApiTypes.TaskPlanEntry,
  context: PlanningContext,
  parentTaskId: string,
  dependsOn: string[],
): ApiTypes.CreateTaskRequest {
  const agentId = entry.agentId ?? context.agentId;
  return {
    title: entry.title,
    description: entry.description,
    ...(entry.expectedOutcome
      ? { expectedOutcome: entry.expectedOutcome }
      : {}),
    requirements: entry.requirements ?? [],
    constraints: entry.constraints ?? [],
    deliverables: entry.deliverables ?? [],
    acceptanceCriteria: entry.acceptanceCriteria ?? [],
    ...(entry.inputFiles?.length ? { inputFiles: entry.inputFiles } : {}),
    agentId,
    serviceAccountId: context.serviceAccountId,
    parentTaskId,
    dependsOn,
    review: reviewFor(context, agentId),
  };
}

/** An entry made from a task template (`TemplatedTasksService`). */
function fromTemplate(
  entry: ApiTypes.TaskPlanEntry,
  context: PlanningContext,
  parentTaskId: string,
  dependsOn: string[],
): ApiTypes.CreateTaskFromTemplateRequest {
  return {
    ...(entry.template!.version ? { version: entry.template!.version } : {}),
    inputs: entry.template!.inputs ?? {},
    serviceAccountId: context.serviceAccountId,
    parentTaskId,
    dependsOn,
    requirements: entry.requirements ?? [],
    constraints: entry.constraints ?? [],
    deliverables: entry.deliverables ?? [],
    acceptanceCriteria: entry.acceptanceCriteria ?? [],
    // The template's agent isn't known here; a reviewing agent stays only
    // when it isn't the planner's (who wouldn't review its own plan's work).
    review: reviewFor(context, context.agentId),
  };
}

function reviewFor(
  context: PlanningContext,
  agentId: string,
): ApiTypes.TaskReviewSettings {
  return {
    ...context.review,
    // An agent doesn't review its own work.
    agent:
      context.review.agent?.agentId === agentId ? null : context.review.agent,
  };
}

/** Hephaestus itself, creating a plan's subtasks (`requestedBy`). */
function hephaestusPrincipal(sub: string, organizationId: string): Principal {
  return {
    sub,
    subType: 'service',
    organizationId,
    organizationRoles: [],
    projectRoles: {},
    projectId: null,
    taskId: null,
    taskTreeId: null,
    agentId: null,
    agentVersionId: null,
    sessionId: null,
    actor: null,
    scopes: ['platform:read'],
  };
}

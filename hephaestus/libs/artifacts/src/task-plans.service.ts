import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  runAsPrincipal,
  Transactional,
  type ApiTypes,
  type Env,
  type Principal,
} from '@hephaestus/core';
import {
  TaskBudgetsService,
  TaskPlanInvalidError,
  TasksService,
  type TaskResponse,
} from '@hephaestus/tasks';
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
  satisfiedBy,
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
    private readonly budgets: TaskBudgetsService,
    private readonly templatedTasks: TemplatedTasksService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * A top-level task whose plan is given (docs/tasks.md, Predefined plans;
   * `POST …/planned-tasks` and `task.create`'s `planned`): created `waiting`
   * through `TaskBudgetsService` (knowledge, spec, scaffold and budget as
   * for any task), its plan checked as `submit_plan`'s, kept as its final
   * primary `task_plan` artifact (no execution made it, so no
   * `artifact.created`), and its entries made subtasks at once. One
   * transaction: a plan refused (`TASK_PLAN_INVALID`) leaves nothing. The
   * same idempotency key returns the task it made.
   */
  @Transactional()
  async createPredefined(
    organizationId: string,
    projectId: string,
    request: ApiTypes.CreatePlannedTaskRequest,
    idempotencyKey: string,
    callerToken: string | null,
  ): Promise<{ task: TaskResponse; created: boolean }> {
    const { task: dto, plan } = request;
    if (dto.parentTaskId || (dto.dependsOn ?? []).length > 0) {
      throw new TaskPlanInvalidError(
        'A task with a predefined plan is a top-level task: give it no parentTaskId or dependsOn.',
      );
    }
    if ((dto.deliverables ?? []).length > 0) {
      throw new TaskPlanInvalidError(
        "A task with a predefined plan runs nothing itself: its plan's entries have the deliverables.",
      );
    }
    const unchecked = (dto.acceptanceCriteria ?? []).filter(
      (criterion) => !criterion.requirementKey,
    );
    if (unchecked.length > 0) {
      throw new TaskPlanInvalidError(
        `A task with a predefined plan checks nothing itself: its criteria must name a requirement or constraint an entry satisfies (${unchecked.map((criterion) => criterion.key).join(', ')}).`,
      );
    }
    const result = await this.budgets.create(
      organizationId,
      projectId,
      dto,
      idempotencyKey,
      callerToken,
      { waiting: true },
    );
    if (!result.created) {
      return result;
    }
    const content: TaskPlanContent = {
      summary: plan.summary,
      entries: plan.entries,
      outcomeEntryKey: plan.outcomeEntryKey ?? null,
      ...(plan.milestones?.length ? { milestones: plan.milestones } : {}),
    };
    const problems = await this.check(organizationId, result.task.id, content);
    if (problems.length > 0) {
      throw new TaskPlanInvalidError(
        `The plan can't be made: ${problems.slice(0, 10).join(' ')}`,
      );
    }
    const now = new Date();
    const artifact = await this.artifacts.save(
      this.artifacts.create({
        id: uuidv7(),
        organizationId,
        projectId,
        taskId: result.task.id,
        executionId: null,
        agentVersionId: result.task.agentVersionId,
        kind: 'task_plan',
        status: 'final',
        primary: true,
        revisionOf: null,
        deliverableKey: null,
        title: 'Plan',
        metadata: { predefined: 'true' },
        body: content,
        approvalRequiredBy: [],
        review: null,
        createdAt: now,
        updatedAt: now,
        version: 1,
      }),
    );
    await this.makeSubtasks(organizationId, result.task.id, artifact);
    await this.tasks.adoptPredefinedPlan(organizationId, result.task.id, {
      artifactId: artifact.id,
      outcomeEntryKey: content.outcomeEntryKey,
    });
    return {
      task: await this.tasks.findById(
        organizationId,
        projectId,
        result.task.id,
      ),
      created: true,
    };
  }

  /** Every problem with a plan the task submits; empty when it can be made. */
  async check(
    organizationId: string,
    taskId: string,
    plan: PlanInput,
  ): Promise<string[]> {
    const context = await this.tasks.planningContext(organizationId, taskId);
    const problems = planProblems(plan, context.hasRepository, context.parent);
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
    await this.makeSubtasks(organizationId, taskId, plan);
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

  /** Each entry of the plan as a subtask of `taskId` (or of its group). */
  private async makeSubtasks(
    organizationId: string,
    taskId: string,
    plan: ArtifactEntity,
  ): Promise<void> {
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
    ...satisfiedBy(entry, context.parent),
    deliverables: entry.deliverables ?? [],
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
    ...satisfiedBy(entry, context.parent),
    deliverables: entry.deliverables ?? [],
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

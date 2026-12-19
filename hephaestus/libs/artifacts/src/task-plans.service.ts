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

import { ArtifactEntity, type TaskPlanContent } from './artifact.entity.js';
import { TaskPlanUnusableError } from './artifact.errors.js';
import {
  creationOrder,
  MAX_PLAN_DEPTH,
  MAX_TREE_TASKS,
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
    const agentIds = new Set(
      content.entries.map((entry) => entry.agentId ?? context.agentId),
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
    await runAsPrincipal(principal, async () => {
      const created = new Map<string, string>();
      for (const entry of creationOrder(content.entries)) {
        const { task } = await this.tasks.create(
          organizationId,
          context.projectId,
          subtaskOf(entry, context, taskId, created),
          `task-plan:${plan.id}:${entry.key}`,
          undefined,
          [],
          {
            origin: {
              kind: 'task-plan',
              planArtifactId: plan.id,
              entryKey: entry.key,
            },
          },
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

/** An entry as a subtask of the planning task. */
function subtaskOf(
  entry: ApiTypes.TaskPlanEntry,
  context: Awaited<ReturnType<TasksService['planningContext']>>,
  parentTaskId: string,
  created: Map<string, string>,
): ApiTypes.CreateTaskRequest {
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
    agentId: entry.agentId ?? context.agentId,
    serviceAccountId: context.serviceAccountId,
    parentTaskId,
    dependsOn: (entry.dependsOn ?? []).map((key) => created.get(key)!),
    review: {
      ...context.review,
      // An agent doesn't review its own work.
      agent:
        context.review.agent?.agentId === (entry.agentId ?? context.agentId)
          ? null
          : context.review.agent,
    },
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

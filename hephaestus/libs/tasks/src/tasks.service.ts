import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ArrayContains, In, IsNull, Not, type Repository } from 'typeorm';

import {
  AccessControl,
  DomainError,
  findPage,
  HephaestusEvents,
  type HephaestusEventTypes,
  isUniqueViolation,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  assertIfMatch,
} from '@hephaestus/core';
import {
  AgentRoutineNotOwnerError,
  AgentRoutineUnsupportedError,
  AgentsService,
} from '@hephaestus/agents';
import type { BudgetScope } from '@hephaestus/models';
import { OrganizationsService, ProjectsService } from '@hephaestus/tenancy';

import type { CreateTaskRequest } from './dto/create-task.request.js';
import type { ListTasksQuery } from './dto/list-tasks.query.js';
import type { TaskResponse } from './dto/task.response.js';
import type { PinnedKnowledge } from './task-context.js';
import type { PinnedSpec } from './task-spec.js';
import { taskBriefOf } from './task-fields.js';

/** A task's brief as given (`TasksService.briefForPrompt`). */
export type TaskBriefForPrompt = Pick<
  TaskResponse,
  | 'title'
  | 'description'
  | 'expectedOutcome'
  | 'requirements'
  | 'constraints'
  | 'deliverables'
  | 'untrustedInputs'
>;
import { TaskEntity } from './task.entity.js';
import {
  InvalidTaskCriteriaError,
  InvalidTaskDependencyError,
  InvalidTaskTransitionError,
  TaskConcurrencyInvalidError,
  TaskConcurrencySkippedError,
  TaskFieldsInvalidError,
  TaskPlanInvalidError,
  TaskEvidenceInvalidError,
  TaskScaffoldInvalidError,
  TaskParentFinishedError,
} from './task.errors.js';
import { TaskMapper, type TaskTemplateOrigin } from './task.mapper.js';
import {
  isTerminal,
  nextTaskStatus,
  TERMINAL,
  type TaskAction,
  type TaskFailureReason,
  type TaskStatus,
} from './task-transitions.js';

/**
 * How often a planning task's agent may revise its plan after a subtask
 * failed (docs/tasks.md, Subtask failure) before the task fails.
 */
export const MAX_PLAN_REVISIONS = 2;

/** How often a reviewing agent may send work back, unless the task says. */
const DEFAULT_AGENT_REVIEW_ROUNDS = 2;

/** A finished task, as its outcome needs it (`finishedForOutcomes`). */
export interface FinishedTaskFacts {
  taskId: string;
  organizationId: string;
  projectId: string;
  topLevelTaskId: string;
  parentTaskId: string | null;
  agentId: string;
  agentVersionId: string;
  taskTemplateId: string | null;
  taskTemplateVersion: number | null;
  requestedBy: string;
  createdAt: Date;
  status: 'succeeded' | 'failed' | 'cancelled';
  failureReason: TaskFailureReason | null;
  finishedAt: Date;
  pausedSeconds: number;
  reviewWaitSeconds: number;
  pinned: { itemId: string; version: number }[];
  version: number;
}

/**
 * Tasks and subtasks (docs/tasks.md): created with an idempotency key, the
 * agent version pinned, `dependsOn` within one tree; their lifecycle is
 * `task-transitions.ts`. Every change emits its events in the same
 * transaction (outbox). People cancel and retry; the runner (to come) moves
 * tasks through the rest with `transition`.
 */
@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(TaskEntity)
    private readonly tasks: Repository<TaskEntity>,
    private readonly mapper: TaskMapper,
    private readonly organizations: OrganizationsService,
    private readonly projects: ProjectsService,
    private readonly agents: AgentsService,
    private readonly events: HephaestusEvents,
    private readonly access: AccessControl,
  ) {}

  /**
   * A new task, or the one this idempotency key already created (`created:
   * false`), so a retried request or a redelivered command never starts the
   * same task twice.
   */
  /** The task this idempotency key created in the organization, if any. */
  async findByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<TaskResponse | null> {
    const existing = await this.tasks.findOneBy({
      organizationId,
      idempotencyKey,
    });
    return existing ? this.mapper.toResponse(existing) : null;
  }

  /**
   * The task's brief as it was given, outside text still named `{{name}}`,
   * with that text: the agent's prompt marks it as data (`briefOf`).
   */
  async briefForPrompt(
    organizationId: string,
    taskId: string,
  ): Promise<TaskBriefForPrompt> {
    const row = await this.tasks.findOneOrFail({
      where: { organizationId, id: taskId },
      select: {
        id: true,
        title: true,
        instructions: true,
        expectedOutcome: true,
        requirements: true,
        constraints: true,
        deliverables: true,
        untrustedInputs: true,
      },
    });
    return {
      title: row.title,
      description: row.instructions,
      expectedOutcome: row.expectedOutcome,
      requirements: row.requirements,
      constraints: row.constraints,
      deliverables: row.deliverables,
      untrustedInputs: row.untrustedInputs,
    };
  }

  /** The text of the knowledge pinned on a task, for the runner's prompt. */
  async pinnedContext(
    organizationId: string,
    taskId: string,
  ): Promise<PinnedKnowledge[]> {
    const row = await this.tasks.findOne({
      where: { organizationId, id: taskId },
      select: { id: true, contextContent: true },
    });
    return row?.contextContent ?? [];
  }

  @Transactional()
  async create(
    organizationId: string,
    projectId: string,
    dto: CreateTaskRequest,
    idempotencyKey: string,
    /** A task from a template: its version and criteria (TemplatesService). */
    template?: TaskTemplateOrigin,
    /** The knowledge pinned on it (`TaskContextSource`, before). */
    context: PinnedKnowledge[] = [],
    /**
     * A council plan's task: its origin, and for the plan task itself
     * `waiting` from the start (nobody runs it; its subtasks are the work).
     */
    plan?: { origin: ApiTypes.TaskOrigin | null; waiting?: boolean },
    /** Its scaffold, pinned before (`ScaffoldPins`): `dto.scaffold` checked. */
    scaffold: ApiTypes.TaskScaffold | null = null,
    /**
     * The spec it implements, read before (`TaskSpecs`): its requirements
     * follow the request's, its criteria the template's (`source: spec`).
     */
    spec: PinnedSpec | null = null,
  ): Promise<{ task: TaskResponse; created: boolean }> {
    const existing = await this.findByIdempotencyKey(
      organizationId,
      idempotencyKey,
    );
    if (existing) {
      return { task: existing, created: false };
    }

    await this.projects.assertAcceptsWrites(organizationId, projectId);
    if (
      dto.workContext &&
      (dto.workContext.organizationId !== organizationId ||
        dto.workContext.agentId !== dto.agentId)
    ) {
      throw new TaskFieldsInvalidError(
        "A task's work context is its own organization's, and its agent the task's",
      );
    }
    await this.assertEvidence(organizationId, dto.evidence?.taskIds ?? []);
    const agentVersionId = await this.agents.versionToPin(
      organizationId,
      dto.agentId,
      dto.agentVersionId,
      // Trial versions are for evaluations: platform services' tasks (Kriterion's).
      this.access.principal().scopes.includes('platform:read'),
    );
    const reviewAgent = await this.reviewAgentFor(organizationId, dto);
    await this.assertScaffoldable(
      organizationId,
      dto,
      agentVersionId,
      scaffold,
    );

    let topLevelTaskId: string | null = null;
    let repositoryLinkId = dto.repository?.linkId ?? null;
    let repositoryBaseCommit = dto.repository?.baseCommit ?? null;
    if (dto.parentTaskId) {
      const parent = await this.load(
        organizationId,
        projectId,
        dto.parentTaskId,
      );
      if (isTerminal(parent.status)) {
        throw new TaskParentFinishedError(parent.id);
      }
      topLevelTaskId = parent.topLevelTaskId;
      if (repositoryBaseCommit) {
        throw new TaskFieldsInvalidError(
          "A repository's baseCommit is only for a top-level task: its subtasks start from the same commit",
        );
      }
      if (
        parent.repositoryBaseCommit &&
        repositoryLinkId &&
        repositoryLinkId !== parent.repositoryLinkId
      ) {
        throw new TaskFieldsInvalidError(
          "A replay's subtasks work in its repository, at its commit",
        );
      }
      // The tree shares a branch (docs/git.md), so a repository too.
      repositoryLinkId ??= parent.repositoryLinkId;
      repositoryBaseCommit = parent.repositoryBaseCommit;
    }
    if (dto.onBehalfOf && this.access.principal().subType !== 'service') {
      throw new ForbiddenException(
        'Only platform services ask for a task on behalf of someone (onBehalfOf)',
      );
    }
    await this.assertRoutineOwner(
      organizationId,
      dto.agentId,
      agentVersionId,
      topLevelTaskId,
      dto.onBehalfOf ?? null,
    );
    const criteria = [
      ...(template?.acceptanceCriteria ?? []),
      ...(spec?.criteria ?? []),
      ...(dto.acceptanceCriteria ?? []),
    ];
    const brief = taskBriefOf(
      spec
        ? {
            ...(dto as ApiTypes.CreateTaskRequest),
            requirements: [...(dto.requirements ?? []), ...spec.requirements],
          }
        : dto,
      criteria,
      repositoryLinkId !== null,
    );
    const keys = [...criteria, ...brief.deliverableCriteria].map(
      (criterion) => criterion.key,
    );
    if (new Set(keys).size !== keys.length) {
      throw new InvalidTaskCriteriaError(
        'Acceptance criteria need unique keys',
      );
    }
    // Pinned before (EvaluatorPins): a task is judged by one version.
    const unpinned = criteria.find(
      ({ check }) => check.type === 'judge' && !check.evaluatorVersionId,
    );
    if (unpinned) {
      throw new InvalidTaskCriteriaError(
        `The judge check of ${unpinned.key} names no evaluator version`,
      );
    }
    if (dto.concurrencyLimit && dto.parentTaskId) {
      throw new TaskConcurrencyInvalidError();
    }
    if (dto.concurrency) {
      if (dto.parentTaskId) {
        throw new TaskConcurrencyInvalidError();
      }
      await this.applyConcurrency(organizationId, projectId, dto.concurrency);
    }
    const dependsOn = [...new Set(dto.dependsOn ?? [])];
    const notDependedOn = (dto.inputArtifacts ?? []).find(
      (input) => 'taskId' in input && !dependsOn.includes(input.taskId),
    );
    if (notDependedOn && 'taskId' in notDependedOn) {
      throw new TaskFieldsInvalidError(
        `The input artifact of task ${notDependedOn.taskId} needs that task in dependsOn, so it has succeeded before this one starts`,
      );
    }
    const ready = await this.dependenciesSucceeded(
      organizationId,
      topLevelTaskId,
      dependsOn,
    );

    const entity = this.mapper.toEntity(
      {
        dto,
        organizationId,
        projectId,
        agentVersionId,
        reviewAgent,
        topLevelTaskId,
        requestedBy: this.access.principal().sub,
        idempotencyKey,
        status: plan?.waiting ? 'waiting' : ready ? 'queued' : 'blocked',
        repositoryLinkId,
        repositoryBaseCommit,
        template,
        context,
        brief,
        origin: plan?.origin ?? null,
        scaffold,
        spec,
      },
      new Date(),
    );
    try {
      await this.tasks.insert(entity);
    } catch (error) {
      // Two requests with the same key at once: the other one won.
      if (isUniqueViolation(error)) {
        const winner = await this.tasks.findOneByOrFail({
          organizationId,
          idempotencyKey,
        });
        return { task: this.mapper.toResponse(winner), created: false };
      }
      throw error;
    }
    await this.events.emit({
      eventType: 'task.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId,
      payload: {
        taskId: entity.id,
        parentTaskId: entity.parentTaskId,
        topLevelTaskId: entity.topLevelTaskId,
        agentId: entity.agentId,
        agentVersionId: entity.agentVersionId,
        serviceAccountId: entity.serviceAccountId,
        requestedBy: entity.requestedBy,
        idempotencyKey,
        status: entity.status,
        taskTemplateId: entity.taskTemplateId,
        taskTemplateVersion: entity.taskTemplateVersion,
        workContext: entity.workContext,
        evidenceTaskIds: entity.evidenceTaskIds ?? [],
      },
    });

    return { task: this.mapper.toResponse(entity), created: true };
  }

  /**
   * A curator's evidence (../docs/skill-evolution.md, The extraction task):
   * finished tasks of the organization, which a person asking must be able
   * to read; a service (Agora) read them with the person's token first.
   */
  private async assertEvidence(
    organizationId: string,
    taskIds: string[],
  ): Promise<void> {
    if (taskIds.length === 0) return;
    const ids = [...new Set(taskIds)];
    const found = await this.tasks.find({
      where: { organizationId, id: In(ids) },
      select: { id: true, projectId: true, status: true },
    });
    const missing = ids.filter((id) => !found.some((task) => task.id === id));
    if (missing.length > 0) {
      throw new TaskEvidenceInvalidError(
        `The organization has no task ${missing.join(', ')}`,
      );
    }
    const unfinished = found.filter((task) => !isTerminal(task.status));
    if (unfinished.length > 0) {
      throw new TaskEvidenceInvalidError(
        `Evidence must be finished tasks: ${unfinished.map((task) => task.id).join(', ')} isn't`,
      );
    }
    if (this.access.principal().subType === 'user') {
      for (const projectId of new Set(found.map((task) => task.projectId))) {
        try {
          this.access.assertProjectPermission(projectId, 'task:read');
        } catch {
          throw new TaskEvidenceInvalidError(
            "Evidence must be tasks you can read: a project's isn't",
          );
        }
      }
    }
  }

  /**
   * A task's brief and criteria as given, for a platform service (Kriterion's
   * suites from tasks, ../docs/skill-evolution.md): nothing else of it, the
   * untrusted inputs' values left out, and what else it needed (`needs`).
   */
  async briefOf(
    organizationId: string,
    taskId: string,
  ): Promise<ApiTypes.TaskBriefResponse> {
    await this.organizations.assertExists(organizationId);
    const task = await this.tasks.findOneBy({ organizationId, id: taskId });
    if (!task) throw new NotFoundException('Task not found');
    const needs: ApiTypes.TaskBriefResponse['needs'] = [];
    // A replay starts where the task's first checkout did.
    const startCommit = task.repositoryBaseCommit ?? task.repositoryStartCommit;
    if (task.repositoryLinkId && !startCommit) needs.push('repository');
    if (task.scaffold) needs.push('scaffold');
    if (task.context.length > 0) needs.push('context');
    if (task.untrustedInputs.length > 0) needs.push('untrusted_inputs');
    if (task.inputArtifacts.length > 0) needs.push('input_artifacts');
    return {
      taskId: task.id,
      organizationId: task.organizationId,
      projectId: task.projectId,
      parentTaskId: task.parentTaskId,
      status: task.status,
      agentId: task.agentId,
      taskTemplateId: task.taskTemplateId,
      title: task.title,
      description: task.instructions,
      expectedOutcome: task.expectedOutcome,
      requirements: task.requirements,
      constraints: task.constraints,
      deliverables: task.deliverables,
      acceptanceCriteria: task.acceptanceCriteria,
      replay: {
        repository:
          task.repositoryLinkId && startCommit
            ? { linkId: task.repositoryLinkId, baseCommit: startCommit }
            : null,
        inputFiles: task.inputFileIds.map((fileId) => ({ fileId })),
      },
      needs,
    };
  }

  /**
   * The commit a task's first checkout started from (`briefOf`'s
   * `replay`): kept once, so later executions (on a branch that moved)
   * don't change it.
   */
  async recordStartCommit(taskId: string, sha: string): Promise<void> {
    await this.tasks
      .createQueryBuilder()
      .update()
      .set({ repositoryStartCommit: sha })
      .where('id = :taskId AND repository_start_commit IS NULL', { taskId })
      .execute();
  }

  /**
   * A curator's evidence task, for its `get_task_evidence` tool: only one
   * of the curating task's own evidence (no caller: the runner's).
   */
  async evidenceOf(
    curating: Pick<TaskResponse, 'organizationId' | 'evidence'>,
    taskId: string,
  ): Promise<TaskResponse | null> {
    if (!curating.evidence?.taskIds.includes(taskId)) return null;
    const entity = await this.tasks.findOneBy({
      organizationId: curating.organizationId,
      id: taskId,
    });
    return entity ? this.mapper.toResponse(entity) : null;
  }

  /**
   * A scaffold (../docs/archeion.md, Scaffolds on tasks) is pinned before
   * the task is created, is written into a sandbox (the agent version must
   * have one), and is a top-level task's own: a subtask works on its tree's
   * branch, which has it already.
   */
  private async assertScaffoldable(
    organizationId: string,
    dto: CreateTaskRequest,
    agentVersionId: string,
    scaffold: ApiTypes.TaskScaffold | null,
  ): Promise<void> {
    if (!dto.scaffold && !scaffold) return;
    if (!scaffold) {
      throw new TaskScaffoldInvalidError("The task's scaffold wasn't pinned");
    }
    if (dto.parentTaskId) {
      throw new TaskScaffoldInvalidError(
        'A subtask has no scaffold of its own: it works on its tree’s branch.',
      );
    }
    if (
      !(await this.agents.hasSandbox(
        organizationId,
        dto.agentId,
        agentVersionId,
      ))
    ) {
      throw new TaskScaffoldInvalidError(
        "A scaffold is written into the agent's sandbox, and its version runs without one (runtime.sandboxRequired).",
      );
    }
  }

  /**
   * A routine agent runs on its owner's Claude subscription
   * (docs/routines.md): only tasks its owner asked for, or subtasks of a
   * tree its owner started (a plan's), may use it.
   */
  private async assertRoutineOwner(
    organizationId: string,
    agentId: string,
    agentVersionId: string,
    topLevelTaskId: string | null,
    onBehalfOf: string | null,
  ): Promise<void> {
    const routine = await this.agents.routineOf(
      organizationId,
      agentId,
      agentVersionId,
    );
    const owner = routine?.ownerUserId;
    // Its owner's work: asked for by them, by a platform service on their
    // behalf (an automation they made), or under such a task.
    if (
      !routine ||
      this.access.principal().sub === owner ||
      onBehalfOf === owner
    ) {
      return;
    }
    const top = topLevelTaskId
      ? await this.tasks.findOne({
          where: { organizationId, id: topLevelTaskId },
          select: { id: true, requestedBy: true, onBehalfOf: true },
        })
      : null;
    if (top?.requestedBy !== owner && top?.onBehalfOf !== owner) {
      throw new AgentRoutineNotOwnerError(agentId);
    }
  }

  /**
   * The task's reviewing agent (docs/agent-reviews.md) with its version
   * pinned, or null: another agent than the task's, and only for results a
   * person approves.
   */
  private async reviewAgentFor(
    organizationId: string,
    { agentId, review }: CreateTaskRequest,
  ): Promise<Required<ApiTypes.TaskReviewAgent> | null> {
    const agent = review?.agent;
    if (!agent) {
      return null;
    }
    if (agent.agentId === agentId) {
      throw new TaskFieldsInvalidError(
        "An agent can't review its own work: choose another one for review.agent",
      );
    }
    if (review.artifactKinds.length === 0) {
      throw new TaskFieldsInvalidError(
        'A reviewing agent looks at results a person approves: name their kinds in review.artifactKinds',
      );
    }
    const agentVersionId = await this.agents.versionToPin(
      organizationId,
      agent.agentId,
      agent.agentVersionId,
    );
    if (
      await this.agents.routineOf(organizationId, agent.agentId, agentVersionId)
    ) {
      throw new AgentRoutineUnsupportedError(
        agent.agentId,
        "review other agents' work",
      );
    }
    return {
      agentId: agent.agentId,
      agentVersionId,
      maxRounds: agent.maxRounds ?? DEFAULT_AGENT_REVIEW_ROUNDS,
    };
  }

  /**
   * A concurrency key's policy (docs/tasks.md, Concurrency), before a new
   * task with it is created. Creates with the same key take turns (an
   * advisory lock for the transaction), so two never both see none.
   * `skip` refuses while an unfinished task has the key, `cancel-previous`
   * cancels those, `queue` lets the new one wait (`TaskQueue` doesn't
   * start it before them).
   */
  private async applyConcurrency(
    organizationId: string,
    projectId: string,
    { key, policy }: ApiTypes.TaskConcurrency,
  ): Promise<void> {
    await this.tasks.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`concurrency:${projectId}:${key}`],
    );
    const active = await this.tasks.find({
      where: {
        organizationId,
        projectId,
        concurrencyKey: key,
        status: Not(In([...TERMINAL])),
      },
      order: { createdAt: 'ASC' },
    });
    if (active.length === 0 || policy === 'queue') {
      return;
    }
    if (policy === 'skip') {
      throw new TaskConcurrencySkippedError(key, active[0].id);
    }
    for (const task of active) {
      await this.cancel(organizationId, projectId, task.id);
    }
  }

  async list(
    organizationId: string,
    projectId: string,
    query: ListTasksQuery,
  ): Promise<Page<TaskResponse>> {
    await this.organizations.assertExists(organizationId);
    const { parentTaskId, status, ...page } = query;
    const entities = await findPage(
      this.tasks,
      {
        where: {
          organizationId,
          projectId,
          ...(parentTaskId ? { parentTaskId } : {}),
          ...(status ? { status } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<TaskResponse> {
    await this.organizations.assertExists(organizationId);
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, taskId),
    );
  }

  /**
   * The organization's unfinished tasks, top-level ones first (cancelling
   * one cancels the tasks under it): what a deletion stops.
   */
  async unfinished(
    organizationId: string,
  ): Promise<{ id: string; projectId: string }[]> {
    return this.tasks
      .createQueryBuilder('task')
      .select(['task.id', 'task.projectId'])
      .where('task.organizationId = :organizationId', { organizationId })
      .andWhere('task.status NOT IN (:...terminal)', {
        terminal: [...TERMINAL],
      })
      .orderBy('task.parentTaskId', 'ASC', 'NULLS FIRST')
      .addOrderBy('task.createdAt', 'ASC')
      .getMany();
  }

  /**
   * Cancels the task and every unfinished task under it (docs/tasks.md,
   * Cancellation). Idempotent; a succeeded or failed task stays as it is
   * (`TASK_INVALID_TRANSITION`). A suspended organization can still cancel.
   */
  @Transactional()
  async cancel(
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<TaskResponse> {
    await this.organizations.assertExists(organizationId);
    const task = await this.load(organizationId, projectId, taskId, true);
    assertIfMatch(task.version, `Task ${taskId}`);
    if (task.status === 'cancelled') {
      return this.mapper.toResponse(task);
    }
    if (!nextTaskStatus(task.status, 'cancel')) {
      throw new InvalidTaskTransitionError(task.id, task.status, 'cancel');
    }
    const cancelledBy = this.access.optionalPrincipal()?.sub ?? null;
    await this.apply(task, 'cancelled', 'cancelled', null, cancelledBy);
    for (const descendant of await this.unfinishedDescendants(task)) {
      await this.apply(
        descendant,
        'cancelled',
        'cancelled-with-parent',
        null,
        cancelledBy,
      );
    }
    await this.settleParent(task);
    return this.mapper.toResponse(task);
  }

  /**
   * Retries a failed task: a new attempt of the same task with the same
   * pinned inputs, `queued` (or `blocked` until its dependencies succeed).
   */
  @Transactional()
  async retry(
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<TaskResponse> {
    await this.projects.assertAcceptsWrites(organizationId, projectId);
    const task = await this.load(organizationId, projectId, taskId, true);
    assertIfMatch(task.version, `Task ${taskId}`);
    if (!nextTaskStatus(task.status, 'retry')) {
      throw new InvalidTaskTransitionError(task.id, task.status, 'retry');
    }
    if (task.plan?.predefined) {
      // Its agent never planned it: a retry would have the agent plan afresh.
      throw new TaskPlanInvalidError(
        `Task ${task.id} ran a predefined plan; create it again instead of retrying it.`,
      );
    }
    if (task.parentTaskId) {
      const parent = await this.tasks.findOneBy({
        organizationId,
        id: task.parentTaskId,
      });
      // A plan task that failed with it: retry the plan instead.
      if (parent && isTerminal(parent.status)) {
        throw new TaskParentFinishedError(parent.id);
      }
    }
    const ready = await this.dependenciesSucceeded(
      organizationId,
      task.topLevelTaskId,
      task.dependsOn,
    );
    task.attempt += 1;
    // A new attempt plans afresh: the last plan's subtasks are its past.
    task.plan = null;
    task.planFailure = null;
    task.finishedAt = null;
    task.nextAttemptAt = null;
    await this.apply(task, ready ? 'queued' : 'blocked', 'retry', null, null);
    return this.mapper.toResponse(task);
  }

  /**
   * Moves a task through its lifecycle (the runner; no HTTP route). On
   * success, its dependents whose dependencies have all succeeded become
   * `queued`. `requeue` takes `notBefore` (the backoff); `reason` replaces
   * the action in `task.status-changed`.
   */
  /**
   * Gives a task created `waiting` the predefined plan its subtasks were
   * just made from (docs/tasks.md, Predefined plans), so it settles like a
   * planning task: no transition, since it waits already.
   */
  @Transactional()
  async adoptPredefinedPlan(
    organizationId: string,
    taskId: string,
    plan: Omit<ApiTypes.TaskPlanReference, 'revision' | 'predefined'>,
  ): Promise<void> {
    const task = await this.tasks.findOneByOrFail({
      organizationId,
      id: taskId,
    });
    if (task.status !== 'waiting' || task.plan) {
      throw new Error(`Task ${taskId} isn't waiting for a predefined plan`);
    }
    task.plan = { ...plan, revision: 0, predefined: true };
    await this.tasks.save(task);
  }

  @Transactional()
  async transition(
    organizationId: string,
    taskId: string,
    action: Exclude<TaskAction, 'cancel' | 'retry'>,
    failureReason: TaskFailureReason | null = null,
    options: {
      notBefore?: Date;
      reason?: string;
      /** Required to `succeed`: the artifacts it produced. */
      outcome?: {
        primaryArtifactId: string;
        artifactIds: string[];
        /** Who approved the primary one; null when nobody had to. */
        approvedBy: string | null;
      };
      /** Required to `await-review`: the drafts waiting. */
      draftArtifactIds?: string[];
      /** Required to `pause`: the budget that ran out. */
      pausedFor?: BudgetScope;
      /** Required to `wait-for-subtasks`: the plan that made them. */
      plan?: Omit<ApiTypes.TaskPlanReference, 'revision'>;
    } = {},
  ): Promise<TaskResponse> {
    const task = await this.tasks.findOne({
      where: { id: taskId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }
    const next = nextTaskStatus(task.status, action);
    if (!next) {
      throw new InvalidTaskTransitionError(task.id, task.status, action);
    }
    if (next === 'failed' && !failureReason) {
      throw new Error('A failed task needs a failure reason');
    }
    if (next === 'succeeded') {
      if (!options.outcome) {
        throw new Error('A succeeded task needs its primary artifact');
      }
      task.primaryArtifactId = options.outcome.primaryArtifactId;
    }
    if (next === 'awaiting_review') {
      if (!options.draftArtifactIds?.length) {
        throw new Error('A task awaiting review needs its drafts');
      }
      task.reviewRound += 1;
    }
    if (next === 'paused') {
      if (!options.pausedFor) {
        throw new Error('A paused task needs the budget that ran out');
      }
      task.pausedFor = options.pausedFor;
    }
    if (action === 'wait-for-subtasks') {
      if (!options.plan) {
        throw new Error('A task waiting for subtasks needs its plan');
      }
      // A revised plan counts on from the one whose subtask failed.
      task.plan = {
        ...options.plan,
        revision: task.planFailure?.revision ?? 0,
      };
      task.planFailure = null;
    }
    // Only a requeued task waits (backoff); anything else starts afresh.
    task.nextAttemptAt =
      action === 'requeue' ? (options.notBefore ?? null) : null;
    await this.apply(
      task,
      next,
      options.reason ?? failureReason ?? action,
      next === 'failed' ? failureReason : null,
      null,
      options.outcome?.artifactIds ??
        options.draftArtifactIds ??
        (options.plan ? [options.plan.artifactId] : []),
      options.outcome?.approvedBy ?? null,
    );
    if (next === 'succeeded') {
      await this.unblockDependents(task);
    }
    if (isTerminal(next)) {
      await this.settleParent(task);
    }
    return this.mapper.toResponse(task);
  }

  /**
   * A waiting parent (a council plan's task, docs/councils.md, or a task
   * whose `task_plan` became its subtasks, docs/tasks.md) finishes
   * with its subtasks: when they've all succeeded it succeeds, its primary
   * artifact the outcome entry's; when one fails or is cancelled (other
   * than with it), it fails (`subtask_failed`) and its unfinished subtasks
   * are cancelled, so nothing waits on a failed dependency for ever.
   */
  private async settleParent(child: TaskEntity): Promise<void> {
    if (!child.parentTaskId || !isTerminal(child.status)) {
      return;
    }
    const parent = await this.tasks.findOne({
      where: { organizationId: child.organizationId, id: child.parentTaskId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!parent || parent.status !== 'waiting') {
      return;
    }
    if (
      parent.plan &&
      !(
        child.origin?.kind === 'task-plan' &&
        child.origin.planArtifactId === parent.plan.artifactId
      )
    ) {
      return;
    }
    if (child.status !== 'succeeded') {
      if (await this.returnToPlanner(parent, child)) {
        return;
      }
      await this.apply(
        parent,
        'failed',
        'subtask-failed',
        'subtask_failed',
        null,
      );
      for (const descendant of await this.unfinishedDescendants(parent)) {
        await this.apply(
          descendant,
          'cancelled',
          'cancelled-with-parent',
          null,
          null,
        );
      }
      await this.settleParent(parent);
      return;
    }
    const children = (
      await this.tasks.find({
        where: {
          organizationId: parent.organizationId,
          parentTaskId: parent.id,
        },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
    ).filter(
      // A retried task's earlier plans' subtasks aren't waited for.
      (sibling) =>
        !parent.plan ||
        (sibling.origin?.kind === 'task-plan' &&
          sibling.origin.planArtifactId === parent.plan.artifactId),
    );
    if (children.some((sibling) => sibling.status !== 'succeeded')) {
      return;
    }
    const outcome = outcomeOf(parent, children);
    await this.apply(parent, 'delivering', 'subtasks-succeeded', null, null);
    parent.primaryArtifactId =
      outcome?.primaryArtifactId ?? parent.plan?.artifactId ?? null;
    const artifactIds = children.flatMap((sibling) =>
      sibling.primaryArtifactId ? [sibling.primaryArtifactId] : [],
    );
    if (parent.plan) {
      artifactIds.unshift(parent.plan.artifactId);
    }
    await this.apply(
      parent,
      'succeeded',
      'subtasks-succeeded',
      null,
      null,
      artifactIds,
    );
    await this.unblockDependents(parent);
    await this.settleParent(parent);
  }

  /**
   * A subtask of the parent's own plan failed (docs/tasks.md, Subtask
   * failure): the parent's agent runs again to revise the plan or give up,
   * its plan's unfinished subtasks cancelled first. Not for a council's
   * plan, a cancelled subtask (someone meant it), refused access (a revised
   * plan runs as the same account), or once the plan has been revised
   * `MAX_PLAN_REVISIONS` times: then the parent fails as before.
   */
  private async returnToPlanner(
    parent: TaskEntity,
    child: TaskEntity,
  ): Promise<boolean> {
    if (
      !parent.plan ||
      // Nobody made a predefined plan, so nobody revises it.
      parent.plan.predefined ||
      child.status !== 'failed' ||
      !child.failureReason ||
      child.failureReason === 'access_denied'
    ) {
      return false;
    }
    const revision = (parent.plan.revision ?? 0) + 1;
    if (revision > MAX_PLAN_REVISIONS) {
      return false;
    }
    for (const descendant of await this.unfinishedDescendants(parent)) {
      await this.apply(descendant, 'cancelled', 'plan-revising', null, null);
    }
    parent.planFailure = {
      failedTaskId: child.id,
      failureReason: child.failureReason,
      planArtifactId: parent.plan.artifactId,
      revision,
    };
    await this.apply(parent, 'queued', 'subtask-failed', null, null);
    return true;
  }

  /**
   * Publishes the outcome of a verification round (`task.verified`, for
   * Kriterion); a change to the task's event stream, so its version moves.
   */
  @Transactional()
  async recordVerification(
    organizationId: string,
    taskId: string,
    verification: Omit<HephaestusEventTypes.TaskVerified, 'taskId'>,
  ): Promise<void> {
    await this.emitOn(organizationId, taskId, 'task.verified', verification);
  }

  /** Publishes what the reviewing agent said (`task.agent-reviewed`), likewise. */
  @Transactional()
  async recordAgentReview(
    organizationId: string,
    taskId: string,
    review: Omit<HephaestusEventTypes.TaskAgentReviewed, 'taskId'>,
  ): Promise<void> {
    await this.emitOn(organizationId, taskId, 'task.agent-reviewed', review);
  }

  private async emitOn(
    organizationId: string,
    taskId: string,
    eventType: 'task.verified' | 'task.agent-reviewed',
    payload: object,
  ): Promise<void> {
    const task = await this.tasks.findOne({
      where: { id: taskId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }
    task.version += 1;
    task.updatedAt = new Date();
    await this.tasks.save(task);
    await this.events.emit({
      eventType,
      aggregateId: task.id,
      aggregateVersion: task.version,
      organizationId,
      projectId: task.projectId,
      payload: { taskId: task.id, ...payload } as
        | HephaestusEventTypes.TaskVerified
        | HephaestusEventTypes.TaskAgentReviewed,
    });
  }

  /**
   * What a finished task's outcome needs from the task (docs/outcomes.md),
   * for the runner (no tenancy check); null if unknown.
   */
  async outcomeFacts(
    organizationId: string,
    taskId: string,
  ): Promise<{
    projectId: string;
    agentId: string;
    agentVersionId: string;
    status: TaskStatus;
    pausedSeconds: number;
    reviewWaitSeconds: number;
    pinned: { itemId: string; version: number }[];
  } | null> {
    const task = await this.tasks.findOneBy({ id: taskId, organizationId });
    if (!task) {
      return null;
    }
    return {
      projectId: task.projectId,
      agentId: task.agentId,
      agentVersionId: task.agentVersionId,
      status: task.status,
      pausedSeconds: task.pausedSeconds,
      reviewWaitSeconds: task.reviewWaitSeconds,
      pinned: task.context.map(({ itemId, version }) => ({ itemId, version })),
    };
  }

  /**
   * Finished tasks after `after` (by ID), for the outcomes' backfill
   * (docs/outcomes.md): what each outcome needs from the task. No caller,
   * no access check (a platform operator's route).
   */
  async finishedForOutcomes(
    after: string | null,
    limit: number,
    organizationId?: string,
  ): Promise<FinishedTaskFacts[]> {
    const query = this.tasks
      .createQueryBuilder('task')
      .where("task.status IN ('succeeded', 'failed', 'cancelled')")
      .orderBy('task.id', 'ASC')
      .take(limit);
    if (after) query.andWhere('task.id > :after', { after });
    if (organizationId) {
      query.andWhere('task.organization_id = :organizationId', {
        organizationId,
      });
    }
    const entities = await query.getMany();
    return entities.map((task) => ({
      taskId: task.id,
      organizationId: task.organizationId,
      projectId: task.projectId,
      topLevelTaskId: task.topLevelTaskId,
      parentTaskId: task.parentTaskId,
      agentId: task.agentId,
      agentVersionId: task.agentVersionId,
      taskTemplateId: task.taskTemplateId,
      taskTemplateVersion: task.taskTemplateVersion,
      requestedBy: task.requestedBy,
      createdAt: task.createdAt,
      status: task.status as 'succeeded' | 'failed' | 'cancelled',
      failureReason: task.failureReason,
      finishedAt: task.finishedAt ?? task.statusSince,
      pausedSeconds: task.pausedSeconds,
      reviewWaitSeconds: task.reviewWaitSeconds,
      pinned: task.context.map(({ itemId, version }) => ({ itemId, version })),
      version: task.version,
    }));
  }

  /** A task's status, for the runner (no tenancy check); null if unknown. */
  /** A task, for the runner (no caller, no access check). */
  async get(taskId: string): Promise<TaskResponse> {
    return this.mapper.toResponse(
      await this.tasks.findOneByOrFail({ id: taskId }),
    );
  }

  /** Tasks paused for a budget, oldest first (the runner resumes them; no caller). */
  async paused(limit: number): Promise<TaskResponse[]> {
    const entities = await this.tasks.find({
      where: { status: 'paused' },
      order: { updatedAt: 'ASC' },
      take: limit,
    });
    return entities.map((entity) => this.mapper.toResponse(entity));
  }

  /** A delivery failed and will be tried again (`delivering` waits until then). */
  async deliveryRetryAt(taskId: string, at: Date): Promise<void> {
    await this.tasks.update({ id: taskId }, { nextAttemptAt: at });
  }

  /**
   * The tree's branch should go (docs/git.md, Branches and pull requests):
   * recorded on its top-level task, for the runner to delete.
   */
  async requestBranchCleanup(
    organizationId: string,
    topLevelTaskId: string,
  ): Promise<void> {
    // A replay never pushes, so it has no branch to delete.
    await this.tasks.update(
      { id: topLevelTaskId, organizationId, repositoryBaseCommit: IsNull() },
      { branchCleanupAt: new Date() },
    );
  }

  /** The branch is gone (or was never there), or try again at `retryAt`. */
  async branchCleanupDone(
    taskId: string,
    retryAt: Date | null = null,
  ): Promise<void> {
    await this.tasks.update({ id: taskId }, { branchCleanupAt: retryAt });
  }

  /**
   * The subtasks one of a task's plans made (oldest first), for its agent
   * revising the plan (docs/tasks.md, Subtask failure); no access check.
   */
  async planSubtasks(
    organizationId: string,
    taskId: string,
    planArtifactId: string,
  ): Promise<TaskResponse[]> {
    const children = await this.tasks.find({
      where: { organizationId, parentTaskId: taskId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return children
      .filter(
        (child) =>
          child.origin?.kind === 'task-plan' &&
          child.origin.planArtifactId === planArtifactId,
      )
      .map((child) => this.mapper.toResponse(child));
  }

  /**
   * Where a task stands in its tree, for checking a plan it submits: how
   * deep it is (a top-level task is 0), how many tasks the tree has, its
   * agent, service account, repository and review settings.
   */
  async planningContext(
    organizationId: string,
    taskId: string,
  ): Promise<{
    projectId: string;
    agentId: string;
    serviceAccountId: string;
    hasRepository: boolean;
    review: ApiTypes.TaskReviewSettings;
    depth: number;
    treeSize: number;
    /** What its plan's entries can take on (`satisfies`). */
    parent: {
      requirements: ApiTypes.TaskItem[];
      constraints: ApiTypes.TaskItem[];
      acceptanceCriteria: ApiTypes.AcceptanceCriterion[];
    };
  }> {
    const task = await this.tasks.findOneByOrFail({
      organizationId,
      id: taskId,
    });
    const tree = await this.tasks.find({
      where: { organizationId, topLevelTaskId: task.topLevelTaskId },
      select: { id: true, parentTaskId: true },
    });
    const parents = new Map(tree.map((node) => [node.id, node.parentTaskId]));
    let depth = 0;
    for (
      let parent = task.parentTaskId;
      parent && depth <= tree.length;
      parent = parents.get(parent) ?? null
    ) {
      depth += 1;
    }
    return {
      projectId: task.projectId,
      agentId: task.agentId,
      serviceAccountId: task.serviceAccountId,
      hasRepository: task.repositoryLinkId !== null,
      review: {
        artifactKinds: task.reviewArtifactKinds,
        agent: task.reviewAgent,
      },
      depth,
      treeSize: tree.length,
      parent: {
        requirements: task.requirements,
        constraints: task.constraints,
        acceptanceCriteria: task.acceptanceCriteria,
      },
    };
  }

  /**
   * Why an agent can't run a task in the organization (archived, nothing
   * published), or null when it can.
   */
  async agentProblem(
    organizationId: string,
    agentId: string,
  ): Promise<string | null> {
    try {
      await this.agents.versionToPin(organizationId, agentId);
      return null;
    } catch (error) {
      if (error instanceof DomainError) return error.message;
      if (error instanceof NotFoundException)
        return `Agent ${agentId} not found`;
      throw error;
    }
  }

  async statusOf(
    organizationId: string,
    taskId: string,
  ): Promise<TaskStatus | null> {
    const task = await this.tasks.findOne({
      where: { id: taskId, organizationId },
      select: { id: true, status: true },
    });
    return task?.status ?? null;
  }

  /** Sets the status, bumps the version and emits the events for it. */
  private async apply(
    task: TaskEntity,
    to: TaskStatus,
    reason: string | null,
    failureReason: TaskFailureReason | null,
    cancelledBy: string | null,
    artifactIds: string[] = [],
    approvedBy: string | null = null,
  ): Promise<void> {
    const from = task.status;
    const now = new Date();
    const spent = Math.max(
      0,
      Math.round((now.getTime() - (task.statusSince ?? now).getTime()) / 1000),
    );
    if (from === 'paused' && to !== 'paused') {
      task.pausedSeconds += spent;
    } else if (from === 'awaiting_review' && to !== 'awaiting_review') {
      task.reviewWaitSeconds += spent;
    }
    if (from !== to) {
      task.statusSince = now;
    }
    task.status = to;
    if (to !== 'paused') {
      task.pausedFor = null;
    }
    task.failureReason = failureReason;
    task.updatedAt = now;
    if (isTerminal(to)) {
      task.finishedAt = now;
    }
    task.version += 1;
    await this.tasks.save(task);

    const base = {
      aggregateId: task.id,
      aggregateVersion: task.version,
      organizationId: task.organizationId,
      projectId: task.projectId,
    };
    await this.events.emit({
      ...base,
      eventType: 'task.status-changed',
      payload: { taskId: task.id, from, to, reason },
    });
    if (to === 'succeeded') {
      await this.events.emit({
        ...base,
        eventType: 'task.succeeded',
        payload: {
          taskId: task.id,
          topLevelTaskId: task.topLevelTaskId,
          agentId: task.agentId,
          requestedBy: task.requestedBy,
          primaryArtifactId: task.primaryArtifactId!,
          artifactIds,
          approvedBy,
        },
      });
    } else if (to === 'failed' && failureReason) {
      await this.events.emit({
        ...base,
        eventType: 'task.failed',
        payload: {
          taskId: task.id,
          topLevelTaskId: task.topLevelTaskId,
          agentId: task.agentId,
          requestedBy: task.requestedBy,
          failureReason,
        },
      });
    } else if (to === 'awaiting_review') {
      await this.events.emit({
        ...base,
        eventType: 'task.awaiting-review',
        payload: {
          taskId: task.id,
          topLevelTaskId: task.topLevelTaskId,
          requestedBy: task.requestedBy,
          draftArtifactIds: artifactIds,
          round: task.reviewRound,
        },
      });
    } else if (to === 'paused' && task.pausedFor) {
      await this.events.emit({
        ...base,
        eventType: 'task.paused',
        payload: {
          taskId: task.id,
          topLevelTaskId: task.topLevelTaskId,
          agentId: task.agentId,
          requestedBy: task.requestedBy,
          scope: task.pausedFor,
        },
      });
    } else if (from === 'paused' && to === 'queued') {
      await this.events.emit({
        ...base,
        eventType: 'task.resumed',
        payload: { taskId: task.id, topLevelTaskId: task.topLevelTaskId },
      });
    } else if (to === 'cancelled') {
      await this.events.emit({
        ...base,
        eventType: 'task.cancelled',
        payload: {
          taskId: task.id,
          topLevelTaskId: task.topLevelTaskId,
          cancelledBy,
        },
      });
    }
  }

  /**
   * Whether every dependency has succeeded. They must exist under the same
   * top-level task (docs/tasks.md: same tree), so a new top-level task
   * (`topLevelTaskId` null) can't have any.
   */
  private async dependenciesSucceeded(
    organizationId: string,
    topLevelTaskId: string | null,
    dependsOn: string[],
  ): Promise<boolean> {
    if (dependsOn.length === 0) {
      return true;
    }
    if (!topLevelTaskId) {
      throw new InvalidTaskDependencyError(
        'A top-level task has nothing to depend on in its tree',
      );
    }
    const found = await this.tasks.find({
      where: { organizationId, id: In(dependsOn) },
      select: { id: true, topLevelTaskId: true, status: true },
    });
    if (
      found.length !== dependsOn.length ||
      found.some((t) => t.topLevelTaskId !== topLevelTaskId)
    ) {
      throw new InvalidTaskDependencyError(
        'Tasks can only depend on tasks under the same top-level task',
      );
    }
    return found.every((t) => t.status === 'succeeded');
  }

  /** Blocked tasks waiting on `task` whose dependencies have now all succeeded. */
  private async unblockDependents(task: TaskEntity): Promise<void> {
    const dependents = await this.tasks.find({
      where: {
        organizationId: task.organizationId,
        topLevelTaskId: task.topLevelTaskId,
        status: 'blocked',
        dependsOn: ArrayContains([task.id]),
      },
      lock: { mode: 'pessimistic_write' },
    });
    for (const dependent of dependents) {
      if (
        await this.dependenciesSucceeded(
          task.organizationId,
          dependent.topLevelTaskId,
          dependent.dependsOn,
        )
      ) {
        await this.apply(dependent, 'queued', 'dependencies-met', null, null);
      }
    }
  }

  /** Every unfinished task under `task`, parents before children. */
  private async unfinishedDescendants(task: TaskEntity): Promise<TaskEntity[]> {
    const tree = await this.tasks.find({
      where: {
        organizationId: task.organizationId,
        topLevelTaskId: task.topLevelTaskId,
      },
      lock: { mode: 'pessimistic_write' },
    });
    const children = new Map<string, TaskEntity[]>();
    for (const node of tree) {
      if (node.parentTaskId) {
        children.set(node.parentTaskId, [
          ...(children.get(node.parentTaskId) ?? []),
          node,
        ]);
      }
    }
    const result: TaskEntity[] = [];
    const queue = [...(children.get(task.id) ?? [])];
    while (queue.length) {
      const node = queue.shift()!;
      if (!isTerminal(node.status)) {
        result.push(node);
      }
      queue.push(...(children.get(node.id) ?? []));
    }
    return result;
  }

  /** Scoped to the organization and project: another one's task is a 404. */
  private async load(
    organizationId: string,
    projectId: string,
    taskId: string,
    forUpdate = false,
  ): Promise<TaskEntity> {
    const entity = await this.tasks.findOne({
      where: { id: taskId, organizationId, projectId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }
    return entity;
  }
}

/**
 * The subtask whose outcome is a waiting parent's: a task plan's outcome
 * entry (none named: the plan itself, so null), a council plan's outcome
 * entry, else the last subtask.
 */
function outcomeOf(
  parent: TaskEntity,
  children: TaskEntity[],
): TaskEntity | null {
  if (parent.plan) {
    const { artifactId, outcomeEntryKey } = parent.plan;
    if (!outcomeEntryKey) return null;
    return (
      children.find(
        (child) =>
          child.origin?.kind === 'task-plan' &&
          child.origin.planArtifactId === artifactId &&
          child.origin.entryKey === outcomeEntryKey,
      ) ?? null
    );
  }
  const origin = parent.origin?.kind === 'council-plan' ? parent.origin : null;
  const outcomeKey = origin?.outcomeEntryKey ?? null;
  return (
    children.find(
      (child) =>
        child.origin?.kind === 'council-plan' &&
        child.origin.entryKey === outcomeKey,
    ) ??
    children.at(-1) ??
    null
  );
}

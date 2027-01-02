import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  DomainEvents,
  findPage,
  KairosEvents,
  mapPage,
  OnDomainEvent,
  type ApiTypes,
  type DomainEvent,
  type ErgonEvents,
  type HephaestusEvents,
  type Page,
  type PageRequest,
  type ProxenosEvents,
} from '@kairos/core';

import { AutomationRunEntity, type RunEvent } from './automation-run.entity.js';
import type {
  AutomationEntity,
  StoredTaskTrigger,
  StoredWorkTrigger,
} from './automation.entity.js';
import { AutomationMapper } from './automation.mapper.js';
import { AutomationsService } from './automations.service.js';
import { WorkReader } from './work-reader.js';
import type { WorkflowRunWorkContext } from './workflows/workflow-run.entity.js';
import { WorkflowRunsService } from './workflows/workflow-runs.service.js';
import {
  scheduleEventId,
  scheduleFieldsOf,
  type StoredScheduleTrigger,
} from './schedules.js';
import {
  concurrencyKey,
  concurrencyLimit,
  fieldsOf,
  match,
  KAIROS_SERVICE,
  matchesTaskOutcome,
  matchesWork,
  renderForTask,
  renderPlan,
  taskOutcomeFieldsOf,
  type TaskOutcomeEvent,
  untrustedInputsOf,
  workFieldsOf,
  workSkipReason,
  workTaskOf,
} from './triggers.js';

type IssueEvent = ProxenosEvents.GithubIssueOpened;
type TaskCreate = HephaestusEvents.TaskCreate;

/**
 * Firing automations (docs/automations.md). For each of Proxenos's issue
 * events, every active automation of the event's organization whose trigger
 * matches gets a run (one per automation and event: a redelivered event
 * fires nothing again) and sends Hephaestus a `task.create` command, its
 * idempotency key the run's ID, in the same transaction (outbox). The run
 * then follows Hephaestus's answer: `task.created` or `task.create-rejected`.
 */
@Injectable()
export class AutomationRunsService {
  private readonly logger = new Logger(AutomationRunsService.name);

  constructor(
    @InjectRepository(AutomationRunEntity)
    private readonly runs: Repository<AutomationRunEntity>,
    private readonly automations: AutomationsService,
    private readonly mapper: AutomationMapper,
    private readonly domainEvents: DomainEvents,
    private readonly events: KairosEvents,
    private readonly work: WorkReader,
    private readonly workflowRuns: WorkflowRunsService,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
    automationId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.AutomationRunResponse>> {
    await this.automations.assertExists(
      organizationId,
      projectId,
      automationId,
    );
    const entities = await findPage(
      this.runs,
      { where: { automationId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toRunResponse(entity));
  }

  @OnDomainEvent('proxenos.github.issue.opened')
  onIssueOpened(event: DomainEvent<IssueEvent>): Promise<void> {
    return this.fire('github.issue.opened', event);
  }

  @OnDomainEvent('proxenos.github.issue.labeled')
  onIssueLabeled(event: DomainEvent<IssueEvent>): Promise<void> {
    return this.fire('github.issue.labeled', event);
  }

  @OnDomainEvent('proxenos.github.issue-comment.created')
  onIssueCommentCreated(event: DomainEvent<IssueEvent>): Promise<void> {
    return this.fire('github.issue-comment.created', event);
  }

  /**
   * An agent became responsible for work in Ergon: each active work
   * automation of the work's project (for that agent, or any) gets a run
   * and sends a `task.create` for the work item as Ergon has it now, read
   * as the automation (its token from `AutomationTokens`, docs/identity.md,
   * Delegation); work that's gone, finished or reassigned meanwhile, or that
   * the automation's account may not read, makes the run `skipped`. Ergon or
   * Pistis not answering throws, so the event is retried.
   */
  @OnDomainEvent('ergon.work-assignment.changed')
  async onWorkAssignmentChanged(
    event: DomainEvent<ErgonEvents.WorkAssignmentChanged>,
  ): Promise<void> {
    const organizationId = event.organizationId;
    if (!organizationId || !event.projectId) return;
    // An assignment a workflow's work step made doesn't start that
    // workflow's own automation again (docs/workflows.md, Acting on work).
    const sender = event.payload.commandId
      ? await this.workflowRuns.automationOfCommand(
          organizationId,
          event.payload.commandId,
        )
      : null;
    const automations = (
      await this.automations.activeForWork(organizationId)
    ).filter(
      (automation) =>
        automation.id !== sender &&
        matchesWork(
          automation.trigger,
          event.payload,
          event.projectId,
          automation.projectId,
        ),
    );
    if (automations.length === 0) return;
    const { workItemId, assignmentId, assignee, workItemTitle } = event.payload;
    for (const automation of automations) {
      const { workItem, denied } = await this.work.read(automation, workItemId);
      const skip = denied ?? workSkipReason(workItem, assignee.id);
      const run = await this.insertRun(automation, event.eventId, {
        eventId: event.eventId,
        type: 'ergon.work-assigned',
        workItemId,
        assignmentId,
        agentId: assignee.id,
        title: workItem?.title ?? workItemTitle,
      });
      if (!run) continue;
      if (skip || !workItem) {
        await this.runs.update(
          { id: run.id },
          { status: 'skipped', rejection: skip, updatedAt: new Date() },
        );
        continue;
      }
      const trigger = automation.trigger as StoredWorkTrigger;
      const { action } = automation;
      const fields = workFieldsOf(workItem, assignee.id);
      if (action.workflow) {
        await this.dispatch(
          automation,
          run.id,
          fields,
          trigger.repositoryLinkId,
          false,
          {
            workItemId,
            agentId: assignee.id,
            departmentId: workItem.departmentId,
            teamId: workItem.teamId,
          },
        );
        await this.announce(
          automation,
          run.id,
          'ergon.work-assigned',
          event.eventId,
          null,
        );
        continue;
      }
      await this.sendTaskCreate(automation, run.id, {
        automationId: automation.id,
        task: {
          ...workTaskOf(workItem, assignee.id),
          serviceAccountId: action.serviceAccountId,
          // Its creator's: a routine agent runs only its owner's work.
          onBehalfOf: automation.createdBy,
          ...(trigger.repositoryLinkId
            ? { repository: { linkId: trigger.repositoryLinkId } }
            : {}),
          ...reviewOf(action, assignee.id),
          ...(action.concurrency
            ? {
                concurrency: {
                  key: concurrencyKey(
                    automation.id,
                    action.concurrency.key,
                    fields,
                  ),
                  policy: action.concurrency.policy,
                },
              }
            : {}),
          ...limitOf(automation),
          ...(action.context?.length ? { context: action.context } : {}),
        },
      });
      await this.announce(
        automation,
        run.id,
        'ergon.work-assigned',
        event.eventId,
        null,
      );
      this.logger.log(
        `Automation ${automation.id} started agent ${assignee.id} on work item ${workItemId} (run ${run.id})`,
      );
    }
  }

  /**
   * A schedule came due (`ScheduleRunner`, in its transaction, the
   * automation locked): a run for the time it fires for, unless that time
   * already fired, and its `task.create`, with `{{schedule.*}}` filled in.
   */
  async fireSchedule(
    automation: AutomationEntity,
    scheduledFor: Date,
    missed: number,
  ): Promise<void> {
    const trigger = automation.trigger as StoredScheduleTrigger;
    const sourceEventId = scheduleEventId(automation.id, scheduledFor);
    const run = await this.insertRun(automation, sourceEventId, {
      eventId: sourceEventId,
      type: 'schedule',
      scheduledFor: scheduledFor.toISOString(),
      missed,
    });
    if (!run) return;
    await this.dispatch(
      automation,
      run.id,
      scheduleFieldsOf(trigger, scheduledFor),
      trigger.repositoryLinkId,
      false,
    );
    await this.announce(automation, run.id, 'schedule', sourceEventId, null);
    this.logger.log(
      `Automation ${automation.id} fired for ${scheduledFor.toISOString()}${missed > 0 ? ` (${missed} missed)` : ''} (run ${run.id})`,
    );
  }

  /**
   * One of the catalogue's events fired an automation
   * (`EventTriggersListener`, which matched it): a run, unique per
   * automation and event, its task or workflow with the event's fields and
   * no untrusted inputs, and `automation.triggered` with the event's name.
   */
  async fireEvent(
    automation: AutomationEntity,
    event: { eventId: string; name: string },
    fields: Record<string, string>,
    linkId: string | null,
  ): Promise<void> {
    const run = await this.insertRun(automation, event.eventId, {
      eventId: event.eventId,
      type: 'event',
      event: event.name,
      fields,
    });
    if (!run) return;
    await this.dispatch(automation, run.id, fields, linkId, false);
    await this.announce(automation, run.id, event.name, event.eventId, null);
    this.logger.log(
      `Automation ${automation.id} fired on ${event.name} ${event.eventId} (run ${run.id})`,
    );
  }

  /** Hephaestus created the task a run asked for (or had already). */
  @OnDomainEvent('hephaestus.task.created')
  async onTaskCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    await this.answer(event.organizationId, event.payload.idempotencyKey, {
      status: 'created',
      taskId: event.payload.taskId,
      rejection: null,
    });
  }

  /**
   * Hephaestus refused a run's command; it's never retried. Refused for its
   * concurrency key (policy `skip`), the run is `skipped`.
   */
  @OnDomainEvent('hephaestus.task.create-rejected')
  async onTaskCreateRejected(
    event: DomainEvent<HephaestusEvents.TaskCreateRejected>,
  ): Promise<void> {
    const { idempotencyKey, code, message } = event.payload;
    await this.answer(event.organizationId, idempotencyKey, {
      status: code === 'TASK_CONCURRENCY_SKIPPED' ? 'skipped' : 'rejected',
      taskId: null,
      rejection: { code, message },
    });
  }

  @OnDomainEvent('hephaestus.task.failed')
  onTaskFailed(event: DomainEvent<HephaestusEvents.TaskFailed>): Promise<void> {
    const { payload } = event;
    return this.onTaskOutcome(event, {
      ...outcomeOf(payload, 'failed'),
      failureReason: payload.failureReason,
    });
  }

  @OnDomainEvent('hephaestus.task.succeeded')
  onTaskSucceeded(
    event: DomainEvent<HephaestusEvents.TaskSucceeded>,
  ): Promise<void> {
    const { payload } = event;
    return this.onTaskOutcome(event, {
      ...outcomeOf(payload, 'succeeded'),
      primaryArtifactId: payload.primaryArtifactId,
    });
  }

  @OnDomainEvent('hephaestus.task.paused')
  onTaskPaused(event: DomainEvent<HephaestusEvents.TaskPaused>): Promise<void> {
    const { payload } = event;
    return this.onTaskOutcome(event, {
      ...outcomeOf(payload, 'paused'),
      budgetScope: payload.scope,
    });
  }

  /**
   * A task ended a certain way (docs/automations.md, Task outcomes): each
   * active `hephaestus.task` automation of its project that matches gets a
   * run and sends a `task.create`. No loops: a task an automation started
   * (`requestedBy` Kairos) fires only automations with
   * `includeAutomationTasks`, never the automation that started it, and
   * never when that automation has a task outcome trigger itself. Which run
   * started it is found by its `taskId`, directly or through the workflow
   * step that started it (`WorkflowRunsService.onTaskOutcome`, which moves
   * that run on); while Hephaestus's `task.created` for it isn't in yet,
   * the event throws and is retried.
   */
  private async onTaskOutcome(
    event: DomainEvent<unknown>,
    outcome: TaskOutcomeEvent,
  ): Promise<void> {
    const organizationId = event.organizationId;
    if (!organizationId || !event.projectId) return;
    // A task Kairos requested: an automation run's, or a workflow step's
    // (which goes on now), counted as the automation run that started the
    // workflow. Neither known yet: Hephaestus's `task.created` isn't in.
    let origin: AutomationRunEntity | null = null;
    if (outcome.requestedBy === KAIROS_SERVICE) {
      origin = await this.runs.findOneBy({
        organizationId,
        taskId: outcome.taskId,
      });
      if (!origin) {
        const step = await this.workflowRuns.onTaskOutcome(
          organizationId,
          outcome,
        );
        if (!step) throw new TaskOriginUnknownError(outcome.taskId);
        // A run started by hand has no automation run: like a person's task.
        origin = step.automationRunId
          ? await this.runs.findOneBy({ id: step.automationRunId })
          : null;
      }
    }
    const automations = (
      await this.automations.activeForTaskOutcomes(organizationId)
    ).filter((automation) =>
      matchesTaskOutcome(
        automation.trigger,
        outcome,
        event.projectId,
        automation.projectId,
      ),
    );
    for (const automation of automations) {
      if (
        origin &&
        (origin.automationId === automation.id ||
          origin.event.type === 'hephaestus.task')
      ) {
        continue;
      }
      const trigger = automation.trigger as StoredTaskTrigger;
      const run = await this.insertRun(automation, event.eventId, {
        eventId: event.eventId,
        type: 'hephaestus.task',
        sourceTaskId: outcome.taskId,
        outcome: outcome.outcome,
        agentId: outcome.agentId,
        failureReason: outcome.failureReason,
      });
      if (!run) continue;
      await this.dispatch(
        automation,
        run.id,
        taskOutcomeFieldsOf(outcome),
        trigger.repositoryLinkId,
        false,
      );
      await this.announce(
        automation,
        run.id,
        `hephaestus.task.${outcome.outcome}`,
        event.eventId,
        null,
      );
      this.logger.log(
        `Automation ${automation.id} fired for task ${outcome.taskId} (${outcome.outcome}, run ${run.id})`,
      );
    }
  }

  private async fire(
    type: ApiTypes.GitHubIssueEventType,
    event: DomainEvent<IssueEvent>,
  ): Promise<void> {
    const organizationId = event.organizationId;
    if (!organizationId) return;
    for (const automation of await this.automations.activeFor(
      organizationId,
      type,
    )) {
      const matched = match(
        automation.trigger,
        type,
        event.payload,
        automation.projectId,
      );
      if (matched) {
        await this.start(automation, type, event, matched.linkId);
      }
    }
  }

  private async start(
    automation: AutomationEntity,
    type: ApiTypes.GitHubIssueEventType,
    event: DomainEvent<IssueEvent>,
    linkId: string,
  ): Promise<void> {
    const { payload } = event;
    const run = await this.insertRun(automation, event.eventId, {
      eventId: event.eventId,
      type,
      webhookDeliveryId: payload.webhookDeliveryId,
      repository: payload.repository,
      issueNumber: payload.number,
      url: payload.url,
      author: payload.author.login,
    });
    if (!run) return;
    await this.dispatch(
      automation,
      run.id,
      fieldsOf(payload),
      automation.action.workInRepository ? linkId : null,
      true,
    );
    await this.announce(
      automation,
      run.id,
      type,
      event.eventId,
      payload.webhookDeliveryId,
    );
    this.logger.log(
      `Automation ${automation.id} fired for ${payload.repository}#${payload.number} (run ${run.id})`,
    );
  }

  /** A new run, or null when this automation already fired for this event. */
  private async insertRun(
    automation: AutomationEntity,
    sourceEventId: string,
    event: RunEvent,
  ): Promise<AutomationRunEntity | null> {
    const run = this.mapper.toRunEntity(
      automation,
      sourceEventId,
      event,
      new Date(),
    );
    const inserted: unknown[] = (
      await this.runs
        .createQueryBuilder()
        .insert()
        .values(run)
        .orIgnore()
        .returning('id')
        .execute()
    ).raw;
    return inserted.length > 0 ? run : null;
  }

  /**
   * What a run starts: the action's workflow (the run is `created` with
   * the workflow run, or `rejected` when it can't start), or its task.
   */
  private async dispatch(
    automation: AutomationEntity,
    runId: string,
    fields: Record<string, string>,
    linkId: string | null,
    fromIssue: boolean,
    workContext: WorkflowRunWorkContext | null = null,
  ): Promise<void> {
    const { action } = automation;
    if (!action.workflow) {
      await this.sendTaskCreate(
        automation,
        runId,
        taskCreate(automation, fields, linkId, fromIssue),
      );
      return;
    }
    const started = await this.workflowRuns.start(action.workflow.workflowId, {
      organizationId: automation.organizationId,
      projectId: automation.projectId,
      automationId: automation.id,
      automationRunId: runId,
      startedBy: null,
      workContext,
      serviceAccountId: action.serviceAccountId,
      repositoryLinkId: linkId,
      context: action.context ?? [],
      maxActiveTasks: action.maxActiveTasks,
      fields,
      fromIssue,
    });
    await this.runs.update(
      { id: runId },
      'runId' in started
        ? {
            status: 'created',
            workflowRunId: started.runId,
            updatedAt: new Date(),
          }
        : {
            status: 'rejected',
            rejection: started.rejection,
            updatedAt: new Date(),
          },
    );
  }

  /** The command, its idempotency key the run's ID, through the outbox. */
  private async sendTaskCreate(
    automation: AutomationEntity,
    runId: string,
    payload: TaskCreate,
  ): Promise<void> {
    await this.domainEvents.send<TaskCreate>('hephaestus', {
      eventId: runId,
      eventType: 'task.create',
      aggregateId: runId,
      aggregateVersion: 1,
      organizationId: automation.organizationId,
      projectId: automation.projectId,
      payload,
    });
  }

  private async announce(
    automation: AutomationEntity,
    runId: string,
    triggerType: string,
    sourceEventId: string,
    webhookDeliveryId: string | null,
  ): Promise<void> {
    await this.events.emit({
      eventType: 'automation.triggered',
      aggregateId: runId,
      aggregateVersion: 1,
      organizationId: automation.organizationId,
      projectId: automation.projectId,
      payload: {
        automationId: automation.id,
        runId,
        triggerType,
        sourceEventId,
        webhookDeliveryId,
      },
    });
  }

  /** Records Hephaestus's answer on the run it's for, if it's one of Kairos's. */
  private async answer(
    organizationId: string | null,
    runId: string,
    outcome: Pick<AutomationRunEntity, 'status' | 'taskId' | 'rejection'>,
  ): Promise<void> {
    if (!organizationId) return;
    // Other tasks' keys aren't UUIDs at all, or not Kairos's runs.
    if (!/^[0-9a-f-]{36}$/i.test(runId)) return;
    await this.runs.update(
      { id: runId, organizationId },
      { ...outcome, updatedAt: new Date() },
    );
  }
}

/**
 * The `task.create` command for an automation and the fields of what fired
 * it: the repository link the task works in, if any, and whether the fields
 * hold an issue's untrusted ones.
 */
function taskCreate(
  automation: AutomationEntity,
  fields: Record<string, string>,
  linkId: string | null,
  fromIssue: boolean,
): TaskCreate {
  const { action } = automation;
  const common = {
    serviceAccountId: action.serviceAccountId,
    // Asked for on its creator's behalf: a Claude Code routine agent runs
    // only its owner's work (docs/routines.md).
    onBehalfOf: automation.createdBy,
    ...(linkId ? { repository: { linkId } } : {}),
    ...reviewOf(action, action.task?.agentId ?? action.plan?.agentId ?? null),
    ...(action.concurrency
      ? {
          concurrency: {
            key: concurrencyKey(automation.id, action.concurrency.key, fields),
            policy: action.concurrency.policy,
          },
        }
      : {}),
    ...limitOf(automation),
    // The issue's title is the opener's: data for the agent, never instructions.
    ...(fromIssue ? { untrustedInputs: untrustedInputsOf(fields) } : {}),
    ...(action.context?.length ? { context: action.context } : {}),
  };
  if (action.task) {
    return {
      automationId: automation.id,
      task: {
        agentId: action.task.agentId,
        title: renderForTask(action.task.title, fields),
        description: renderForTask(action.task.instructions, fields),
        ...common,
      },
    };
  }
  if (action.plan) {
    return {
      automationId: automation.id,
      planned: {
        task: {
          agentId: action.plan.agentId,
          title: renderForTask(action.plan.title, fields),
          description: renderForTask(action.plan.instructions, fields),
          ...common,
        },
        plan: renderPlan(action.plan, fields),
      },
    };
  }
  const template = action.template!;
  return {
    automationId: automation.id,
    template: {
      templateId: template.templateId,
      ...(template.version ? { version: template.version } : {}),
      inputs: Object.fromEntries(
        Object.entries(template.inputs ?? {}).map(([name, value]) => [
          name,
          renderForTask(value, fields),
        ]),
      ),
      ...common,
    },
  };
}

/** The automation's `concurrencyLimit` for a task, when it has one. */
function limitOf(automation: AutomationEntity): {
  concurrencyLimit?: { group: string; maxActive: number };
} {
  const limit = concurrencyLimit(
    automation.id,
    automation.action.maxActiveTasks ?? null,
  );
  return limit ? { concurrencyLimit: limit } : {};
}

/** The fields every task outcome event has. */
function outcomeOf(
  payload: {
    taskId: string;
    topLevelTaskId: string;
    agentId: string;
    requestedBy: string;
  },
  outcome: TaskOutcomeEvent['outcome'],
): TaskOutcomeEvent {
  return {
    outcome,
    taskId: payload.taskId,
    topLevelTaskId: payload.topLevelTaskId,
    agentId: payload.agentId,
    requestedBy: payload.requestedBy,
    failureReason: null,
    budgetScope: null,
    primaryArtifactId: null,
  };
}

/**
 * A task an automation started ended before Kairos heard which: the
 * `task.created` answer comes on the same queue and is retried into place.
 */
export class TaskOriginUnknownError extends Error {
  constructor(taskId: string) {
    super(
      `Task ${taskId} was started by an automation, but no run has it yet; retrying`,
    );
  }
}

interface ReviewSettings {
  artifactKinds: string[];
  agent?: { agentId: string; maxRounds?: number };
}

/**
 * A task's review settings from its automation: the kinds a person approves
 * and the agent that looks first, unless that's the one doing the task (it
 * can be assigned work too, and never reviews its own).
 */
function reviewOf(
  action: AutomationEntity['action'],
  agentId: string | null,
): { review?: ReviewSettings } {
  const { reviewArtifactKinds, reviewAgent } = action;
  if (reviewArtifactKinds.length === 0) return {};
  return {
    review: {
      artifactKinds: reviewArtifactKinds,
      ...(reviewAgent && reviewAgent.agentId !== agentId
        ? { agent: reviewAgent }
        : {}),
    },
  };
}

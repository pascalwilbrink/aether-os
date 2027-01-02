import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@kairos/core';
import {
  AutomationAccounts,
  organizationActiveSql,
  TenancyService,
} from '@kairos/tenancy';

import { AutomationEntity } from './automation.entity.js';
import { AutomationArchivedError } from './automation.errors.js';
import { AutomationMapper } from './automation.mapper.js';
import { eventTriggerProblems } from './events/event-triggers.js';
import { nextFireAt } from './schedules.js';
import { WorkflowsService } from './workflows/workflows.service.js';
import {
  actionProblems,
  storedAction,
  storedTrigger,
  triggerProblems,
} from './triggers.js';

type Response = ApiTypes.AutomationResponse;

/**
 * Automations (docs/automations.md): created, changed, paused, resumed and
 * archived by the project's admins (`automation:manage`, checked on the
 * route), in a project that accepts writes (Polis). What fires them is
 * `AutomationRunsService`.
 *
 * An automation created without a `serviceAccountId` gets its own service
 * account (docs/identity.md), made through `AutomationAccounts` with the
 * caller's token before the automation is stored, and disabled when it's
 * archived. Neither call is made inside a database transaction.
 */
@Injectable()
export class AutomationsService {
  private readonly logger = new Logger(AutomationsService.name);

  constructor(
    @InjectRepository(AutomationEntity)
    private readonly automations: Repository<AutomationEntity>,
    private readonly mapper: AutomationMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly accounts: AutomationAccounts,
    private readonly workflows: WorkflowsService,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & { status?: ApiTypes.AutomationStatus },
  ): Promise<Page<Response>> {
    const { status, ...page } = query;
    const entities = await findPage(
      this.automations,
      {
        where: { organizationId, projectId, ...(status ? { status } : {}) },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(
    organizationId: string,
    projectId: string,
    automationId: string,
  ): Promise<Response> {
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, automationId),
    );
  }

  async create(
    organizationId: string,
    projectId: string,
    request: ApiTypes.AutomationRequest,
    callerToken: string,
  ): Promise<Response> {
    const now = new Date();
    assertValid(request, now);
    await this.assertWorkflowStartable(organizationId, projectId, request);
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const id = this.mapper.newId();
    const named = request.action.serviceAccountId;
    const serviceAccountId =
      named ??
      (await this.accounts.create(callerToken, {
        organizationId,
        projectId,
        owner: { kind: 'automation', id },
        name: request.name,
      }));
    const entity = this.mapper.toEntity(
      id,
      { organizationId, projectId },
      request,
      { serviceAccountId, own: named === undefined },
      this.access.principal().sub,
      now,
    );
    entity.nextFireAt = scheduledFireAt(entity, now);
    try {
      // TypeORM's deep-partial type trips over a plan's free-form entries.
      await this.automations.insert(entity as never);
    } catch (error) {
      if (entity.ownServiceAccount) {
        await this.accounts
          .disable(callerToken, organizationId, serviceAccountId)
          .catch((failure: unknown) =>
            this.logger.warn(
              `Service account ${serviceAccountId} of automation ${id}, never stored, couldn't be disabled: ${failure instanceof Error ? failure.message : String(failure)}`,
            ),
          );
      }
      throw error;
    }
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    projectId: string,
    automationId: string,
    request: ApiTypes.AutomationRequest,
  ): Promise<Response> {
    assertValid(request, new Date());
    await this.assertWorkflowStartable(organizationId, projectId, request);
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    return this.change(organizationId, projectId, automationId, (entity) => {
      if (entity.status === 'archived') {
        throw new AutomationArchivedError(entity.id);
      }
      entity.name = request.name;
      entity.description = request.description ?? '';
      entity.trigger = storedTrigger(request.trigger);
      entity.action = storedAction(
        request.action,
        serviceAccountFor(entity, request.action),
      );
      return true;
    });
  }

  @Transactional()
  async pause(
    organizationId: string,
    projectId: string,
    automationId: string,
  ): Promise<Response> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    return this.setStatus(organizationId, projectId, automationId, 'paused');
  }

  @Transactional()
  async resume(
    organizationId: string,
    projectId: string,
    automationId: string,
  ): Promise<Response> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    return this.setStatus(organizationId, projectId, automationId, 'active');
  }

  /**
   * For good; allowed in a suspended organization or archived project too.
   * Its own service account is disabled first, with the caller's token
   * (Pistis not answering is a `503`, and the automation stays as it was).
   */
  async archive(
    organizationId: string,
    projectId: string,
    automationId: string,
    callerToken: string,
  ): Promise<Response> {
    const entity = await this.load(organizationId, projectId, automationId);
    if (entity.ownServiceAccount && entity.status !== 'archived') {
      assertIfMatch(entity.version, `Automation ${automationId}`);
      await this.accounts.disable(
        callerToken,
        organizationId,
        entity.action.serviceAccountId,
      );
    }
    return this.markArchived(organizationId, projectId, automationId);
  }

  @Transactional()
  private async markArchived(
    organizationId: string,
    projectId: string,
    automationId: string,
  ): Promise<Response> {
    return this.change(organizationId, projectId, automationId, (entity) => {
      if (entity.status === 'archived') return false;
      entity.status = 'archived';
      return true;
    });
  }

  /** An action's workflow is the project's and not archived, else `400`. */
  private async assertWorkflowStartable(
    organizationId: string,
    projectId: string,
    request: ApiTypes.AutomationRequest,
  ): Promise<void> {
    const workflow = request.action.workflow;
    if (!workflow) return;
    const problems = await this.workflows.startProblems(
      organizationId,
      projectId,
      workflow.workflowId,
    );
    if (problems.length > 0) throw validationProblem(problems);
  }

  /** An organization's active automations for an event (`AutomationRunsService`). */
  activeFor(
    organizationId: string,
    event: ApiTypes.GitHubIssueEventType,
  ): Promise<AutomationEntity[]> {
    return this.automations
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere("automation.status = 'active'")
      .andWhere(organizationActiveSql('automation'))
      .andWhere("automation.trigger ->> 'event' = :event", { event })
      .orderBy('automation.createdAt', 'ASC')
      .getMany();
  }

  /** An organization's active work triggers' automations (`AutomationRunsService`). */
  activeForWork(organizationId: string): Promise<AutomationEntity[]> {
    return this.automations
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere("automation.status = 'active'")
      .andWhere(organizationActiveSql('automation'))
      .andWhere("automation.trigger ->> 'type' = 'ergon.work-assigned'")
      .orderBy('automation.createdAt', 'ASC')
      .getMany();
  }

  /** An organization's active automations on one of the catalogue's events (`EventTriggersListener`). */
  activeForEvent(
    organizationId: string,
    event: string,
  ): Promise<AutomationEntity[]> {
    return this.automations
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere("automation.status = 'active'")
      .andWhere(organizationActiveSql('automation'))
      .andWhere("automation.trigger ->> 'type' = 'event'")
      .andWhere("automation.trigger ->> 'event' = :event", { event })
      .orderBy('automation.createdAt', 'ASC')
      .getMany();
  }

  /** An organization's active task outcome triggers' automations (`AutomationRunsService`). */
  activeForTaskOutcomes(organizationId: string): Promise<AutomationEntity[]> {
    return this.automations
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere("automation.status = 'active'")
      .andWhere(organizationActiveSql('automation'))
      .andWhere("automation.trigger ->> 'type' = 'hephaestus.task'")
      .orderBy('automation.createdAt', 'ASC')
      .getMany();
  }

  /** IDs of active schedules due at `now`, the longest due first (`ScheduleRunner`). */
  async dueSchedules(now: Date, limit: number): Promise<string[]> {
    // An organization on hold fires nothing: its schedules wait, and fire
    // once (their missed times counted) when it's active again.
    const due = await this.automations
      .createQueryBuilder('automation')
      .select('automation.id')
      .where("automation.status = 'active'")
      .andWhere('automation.nextFireAt <= :now', { now })
      .andWhere(organizationActiveSql('automation'))
      .orderBy('automation.nextFireAt', 'ASC')
      .addOrderBy('automation.id', 'ASC')
      .limit(limit)
      .getMany();
    return due.map((automation) => automation.id);
  }

  /**
   * The schedule, locked, if it's still active and due at `now`; null when
   * it isn't any more or another instance has it (`SKIP LOCKED`). In the
   * caller's transaction.
   */
  async lockDueSchedule(
    automationId: string,
    now: Date,
  ): Promise<AutomationEntity | null> {
    return this.automations
      .createQueryBuilder('automation')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('automation.id = :automationId', { automationId })
      .andWhere("automation.status = 'active'")
      .andWhere('automation.nextFireAt <= :now', { now })
      .andWhere(organizationActiveSql('automation'))
      .getOne();
  }

  /** When a schedule fires next (`ScheduleRunner`); its `version` stays. */
  async setNextFireAt(automationId: string, next: Date | null): Promise<void> {
    await this.automations.update({ id: automationId }, { nextFireAt: next });
  }

  /** 404 unless the automation is in that project (`AutomationRunsService`). */
  async assertExists(
    organizationId: string,
    projectId: string,
    automationId: string,
  ): Promise<void> {
    await this.load(organizationId, projectId, automationId);
  }

  private setStatus(
    organizationId: string,
    projectId: string,
    automationId: string,
    status: 'active' | 'paused',
  ): Promise<Response> {
    return this.change(organizationId, projectId, automationId, (entity) => {
      if (entity.status === 'archived') {
        throw new AutomationArchivedError(entity.id);
      }
      if (entity.status === status) return false;
      entity.status = status;
      return true;
    });
  }

  /** Locks the automation, applies `apply`, and saves it if it changed. */
  private async change(
    organizationId: string,
    projectId: string,
    automationId: string,
    apply: (entity: AutomationEntity) => boolean,
  ): Promise<Response> {
    const entity = await this.load(
      organizationId,
      projectId,
      automationId,
      true,
    );
    assertIfMatch(entity.version, `Automation ${automationId}`);
    const before = { status: entity.status, trigger: entity.trigger };
    if (apply(entity)) {
      const now = new Date();
      // A new schedule, or one paused or resumed, counts from now: times
      // missed while it was paused don't fire.
      if (
        entity.status !== before.status ||
        JSON.stringify(entity.trigger) !== JSON.stringify(before.trigger)
      ) {
        entity.nextFireAt = scheduledFireAt(entity, now);
      }
      entity.version += 1;
      entity.updatedAt = now;
      await this.automations.save(entity);
    }
    return this.mapper.toResponse(entity);
  }

  private async load(
    organizationId: string,
    projectId: string,
    automationId: string,
    lock = false,
  ): Promise<AutomationEntity> {
    const entity = await this.automations.findOne({
      where: { id: automationId, organizationId, projectId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Automation ${automationId} not found`);
    }
    return entity;
  }
}

/** When an automation's schedule fires next, from `now`; null unless an active schedule. */
function scheduledFireAt(entity: AutomationEntity, now: Date): Date | null {
  return entity.status === 'active' && entity.trigger.type === 'schedule'
    ? nextFireAt(entity.trigger, now)
    : null;
}

/**
 * The service account a changed action runs as: an automation's own stays
 * (naming another is refused), any other is the one named, else the same.
 */
function serviceAccountFor(
  entity: AutomationEntity,
  action: ApiTypes.AutomationAction,
): string {
  const current = entity.action.serviceAccountId;
  const named = action.serviceAccountId;
  if (entity.ownServiceAccount && named !== undefined && named !== current) {
    throw new ValidationProblemException([
      {
        pointer: '/action/serviceAccountId',
        parameter: null,
        code: 'INVALID',
        detail:
          "This automation runs as its own service account, which can't be replaced: leave serviceAccountId out, or give its own.",
      },
    ]);
  }
  return named ?? current;
}

function assertValid(request: ApiTypes.AutomationRequest, now: Date): void {
  const problems = [
    ...triggerProblems(request.trigger, now),
    ...(request.trigger.type === 'event'
      ? eventTriggerProblems(request.trigger)
      : []),
    ...actionProblems(request.trigger, request.action),
  ];
  if (problems.length > 0) throw validationProblem(problems);
}

function validationProblem(
  problems: { pointer: string; detail: string }[],
): ValidationProblemException {
  return new ValidationProblemException(
    problems.map(({ pointer, detail }) => ({
      pointer,
      parameter: null,
      code: 'INVALID',
      detail,
    })),
  );
}

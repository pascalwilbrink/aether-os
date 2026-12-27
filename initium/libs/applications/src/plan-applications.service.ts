import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  DomainError,
  findPage,
  InitiumEvents,
  isUniqueViolation,
  ProblemException,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
  type Principal,
} from '@initium/core';
import {
  isUpstreamProblem,
  PolisGateway,
  type KitProject,
  type KitProjectRequest,
} from '@initium/onboarding';

import { PlanApplicationEntity } from './plan-application.entity.js';
import { PlanApplicationsMapper } from './plan-applications.mapper.js';
import { PlanGateway, type VersionedKind } from './plan-gateway.js';
import {
  ApplicationPlanError,
  applicationSteps,
  filled,
  planProject,
  resultKey,
  type StepRecord,
} from './steps.js';

export const APPLICATION_OPTIONS = Symbol('APPLICATION_OPTIONS');

export interface ApplicationOptions {
  /**
   * Hephaestus keeps a copy of Agora's agents from its events: a task for an
   * agent the plan just published waits for it, this long between tries.
   */
  agentCopyWaitMs: number;
  agentCopyAttempts: number;
}

/** A person's request, with their own token. */
export interface Caller {
  principal: Principal;
  token: string;
}

/** An application still `running` after this long stopped half way. */
const STALE_MS = 10 * 60 * 1000;

/** Archeion's shared template for a setup agent (`../../archeion/examples/setup-agent`). */
const SETUP_AGENT_TEMPLATE = 'template:setup-agent@^1';

class ApplicationError extends DomainError {
  constructor(
    message: string,
    code: 'APPLICATION_INVALID' | 'APPLICATION_RUNNING',
  ) {
    super(message, code);
  }
}

/**
 * Applying Archeion's provisioning plans (`../../docs/archeion.md`, Applying
 * plans): the plan's steps snapshotted, then applied in order with the
 * person's own token, each step's result recorded as it comes back (never
 * a transaction across a call), references filled in from the steps done.
 * A refusal or an owner not answering stops it at that step (`resume`
 * goes on); nothing is rolled back.
 */
@Injectable()
export class PlanApplicationsService {
  private readonly logger = new Logger(PlanApplicationsService.name);

  constructor(
    @InjectRepository(PlanApplicationEntity)
    private readonly applications: Repository<PlanApplicationEntity>,
    private readonly mapper: PlanApplicationsMapper,
    private readonly gateway: PlanGateway,
    private readonly polis: PolisGateway,
    private readonly events: InitiumEvents,
    @Inject(APPLICATION_OPTIONS) private readonly options: ApplicationOptions,
  ) {}

  /** Applies the plan; one already applied is returned as it is. */
  async apply(
    organizationId: string,
    caller: Caller,
    request: ApiTypes.ApplyPlanRequest,
  ): Promise<{
    application: ApiTypes.PlanApplicationResponse;
    created: boolean;
  }> {
    assertMember(caller.principal, organizationId);
    if (request.repositoryId && request.newRepository) {
      throw new ValidationProblemException([
        {
          pointer: '/newRepository',
          parameter: null,
          code: 'INVALID',
          detail:
            'Either an existing repository (repositoryId) or a new one, not both.',
        },
      ]);
    }
    const before = await this.applications.findOneBy({
      organizationId,
      planId: request.planId,
    });
    if (before) {
      return { application: this.mapper.toResponse(before), created: false };
    }
    const plan = await this.gateway.plan(
      caller.token,
      organizationId,
      request.planId,
    );
    let steps: StepRecord[];
    try {
      steps = applicationSteps(plan, request);
    } catch (error) {
      if (error instanceof ApplicationPlanError) {
        throw new ApplicationError(error.message, 'APPLICATION_INVALID');
      }
      throw error;
    }
    const now = new Date();
    const entity = this.applications.create({
      id: uuidv7(),
      organizationId,
      planId: plan.id,
      status: 'running',
      projectRef: planProject(plan),
      serviceAccountId: request.serviceAccountId ?? null,
      repositoryId: request.repositoryId ?? null,
      steps,
      createdBy: caller.principal.sub,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      version: 1,
    });
    try {
      await this.applications.save(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const other = await this.applications.findOneByOrFail({
        organizationId,
        planId: plan.id,
      });
      return { application: this.mapper.toResponse(other), created: false };
    }
    return {
      application: this.mapper.toResponse(await this.run(entity, caller)),
      created: true,
    };
  }

  /**
   * A new project from a starter kit, for the onboarding: Archeion's plan
   * for it (the same `idempotencyKey`, the same plan), applied, or resumed
   * when an earlier attempt stopped. A kit that writes files gets its
   * setup task, run as a service account made for it (`setupAccount`) and,
   * with `setupAgent`, by an agent the plan makes from Archeion's shared
   * setup-agent template. A step that stops again is thrown as its refusal.
   */
  async projectFromKit(
    organizationId: string,
    caller: Caller,
    request: KitProjectRequest,
    idempotencyKey: string,
  ): Promise<KitProject> {
    assertMember(caller.principal, organizationId);
    const plan = await this.gateway.createPlan(
      caller.token,
      organizationId,
      {
        source: { versionId: request.versionId },
        parameters: request.parameters,
        project: request.project,
        ...(request.setupAgent
          ? {
              setupAgent: {
                source: { ref: SETUP_AGENT_TEMPLATE },
                parameters: { ...request.setupAgent },
              },
            }
          : {}),
      },
      idempotencyKey,
    );
    // A setup task runs as a service account of its own, made (or taken
    // over) before the plan is applied.
    const setup = plan.steps.find(
      (step) => step.service === 'hephaestus' && step.type === 'task',
    );
    const serviceAccountId = setup
      ? await this.gateway.setupAccount(
          caller.token,
          caller.principal.sub,
          organizationId,
          {
            name: `Setup: ${request.project.name}`.slice(0, 200),
            description: `The setup task of the project ${request.project.slug} (starter kit plan ${plan.id}) runs as this account. Made when the organization was set up.`,
          },
        )
      : undefined;
    const applied = await this.apply(organizationId, caller, {
      planId: plan.id,
      ...(serviceAccountId ? { serviceAccountId } : {}),
      ...(request.repositoryId ? { repositoryId: request.repositoryId } : {}),
      ...(request.newRepository
        ? { newRepository: request.newRepository }
        : {}),
    });
    let application = applied.application;
    // An earlier attempt's application goes on where it stopped.
    if (!applied.created && application.status !== 'completed') {
      application = await this.resume(organizationId, application.id, caller);
    }
    if (application.status !== 'completed' || !application.projectId) {
      const failed = application.steps.find((step) => step.error);
      throw new ProblemException(
        failed?.error?.status ?? 503,
        failed?.error?.code ?? 'SERVICE_UNAVAILABLE',
        failed?.error?.detail ?? 'The plan stopped before it made the project.',
      );
    }
    return {
      projectId: application.projectId,
      planId: plan.id,
      planApplicationId: application.id,
      serviceAccountId: serviceAccountId ?? null,
      repositoryId: application.repositoryId ?? null,
      setupTaskId: setup
        ? (application.steps.find((step) => step.key === setup.key)
            ?.resourceId ?? null)
        : null,
      makesAutomation: plan.steps.some(
        (step) => step.service === 'kairos' && step.type === 'automation',
      ),
    };
  }

  /** Goes on from the step that stopped it. */
  async resume(
    organizationId: string,
    id: string,
    caller: Caller,
  ): Promise<ApiTypes.PlanApplicationResponse> {
    assertMember(caller.principal, organizationId);
    const entity = await this.load(organizationId, id, caller.principal);
    if (entity.status === 'completed') return this.mapper.toResponse(entity);
    const claimed = await this.applications
      .createQueryBuilder()
      .update()
      .set({ status: 'running', updatedAt: new Date() })
      .where('id = :id', { id })
      .andWhere(
        new Brackets((qb) =>
          qb
            .where(`status = 'stopped'`)
            .orWhere(`(status = 'running' AND updated_at < :stale)`, {
              stale: new Date(Date.now() - STALE_MS),
            }),
        ),
      )
      .execute();
    if (!claimed.affected) {
      throw new ApplicationError(
        `Plan application ${id} is being applied.`,
        'APPLICATION_RUNNING',
      );
    }
    const fresh = await this.load(organizationId, id, caller.principal);
    return this.mapper.toResponse(await this.run(fresh, caller));
  }

  async findById(
    organizationId: string,
    id: string,
    principal: Principal,
  ): Promise<ApiTypes.PlanApplicationResponse> {
    return this.mapper.toResponse(
      await this.load(organizationId, id, principal),
    );
  }

  async list(
    organizationId: string,
    principal: Principal,
    planId: string | undefined,
    page: PageRequest,
  ): Promise<Page<ApiTypes.PlanApplicationResponse>> {
    const found = await findPage(
      this.applications,
      {
        where: {
          organizationId,
          createdBy: principal.sub,
          ...(planId ? { planId } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return {
      items: found.items.map((item) => this.mapper.toResponse(item)),
      nextCursor: found.nextCursor,
    };
  }

  // ---------- applying ----------

  private async run(
    entity: PlanApplicationEntity,
    caller: Caller,
  ): Promise<PlanApplicationEntity> {
    const results = new Map<string, string>();
    const recordResult = (step: StepRecord) => {
      results.set(step.key, step.resourceId as string);
      if (step.versionId) {
        // An agent version pins a policy set's version by it.
        results.set(resultKey(step.key, 'versionId'), step.versionId);
      }
      if (step.service === 'agora' && step.type === 'skill') {
        // An agent version pins a skill by name.
        const { name } = filled(step.request, results) as { name: string };
        results.set(resultKey(step.key, 'name'), name);
      }
    };
    for (const step of entity.steps) {
      if (step.status === 'done' && step.resourceId) {
        recordResult(step);
        continue;
      }
      step.status = 'pending';
      step.error = null;
      try {
        await this.applyStep(entity, step, results, caller);
      } catch (error) {
        step.status = 'failed';
        step.error = problemOf(error);
        entity.status = 'stopped';
        await this.record(entity, 'plan-application.stopped', step);
        if (step.error.status >= 500 && !(error instanceof HttpException)) {
          this.logger.error(`Plan application ${entity.id}: ${String(error)}`);
        }
        return entity;
      }
      step.status = 'done';
      recordResult(step);
      await this.record(entity);
    }
    entity.status = 'completed';
    entity.completedAt = new Date();
    await this.record(entity, 'plan-application.completed');
    return entity;
  }

  private async applyStep(
    entity: PlanApplicationEntity,
    step: StepRecord,
    results: ReadonlyMap<string, string>,
    { principal, token }: Caller,
  ): Promise<void> {
    const org = entity.organizationId;
    const request = filled(step.request, results);
    const projectId = step.projectId ? filled(step.projectId, results) : null;
    switch (`${step.service}/${step.type}`) {
      case 'polis/department':
      case 'polis/team':
      case 'polis/project': {
        const kind = step.type as 'department' | 'team' | 'project';
        const body = request as {
          name: string;
          slug: string;
          description: string;
        };
        step.resourceId = await this.createOrAdopt(
          principal,
          token,
          org,
          kind,
          body.slug,
          () =>
            kind === 'department'
              ? this.polis.createDepartment(token, org, body)
              : kind === 'team'
                ? this.polis.createTeam(token, org, {
                    departmentIds: [],
                    ...body,
                  })
                : this.polis.createProject(token, org, {
                    departmentId: null,
                    ...body,
                  }),
        );
        return;
      }
      case 'agora/agent': {
        const { version, name, description } = request as {
          name: string;
          description: string;
          version?: Record<string, unknown>;
        };
        if (!step.resourceId) {
          step.resourceId = await this.gateway.createAgent(token, org, {
            name,
            description,
          });
          await this.record(entity);
        }
        if (version) {
          if (!step.versionId) {
            step.versionId = await this.gateway.createAgentVersion(
              token,
              org,
              step.resourceId,
              version,
            );
            await this.record(entity);
          }
          await this.gateway.publishAgentVersion(
            token,
            org,
            step.resourceId,
            step.versionId,
          );
        }
        return;
      }
      case 'agora/skill': {
        step.resourceId = await this.gateway.createSkill(
          token,
          principal.sub,
          org,
          request as {
            name: string;
            files: { path: string; content: string }[];
          },
        );
        return;
      }
      case 'hephaestus/task': {
        step.resourceId = await this.withAgentCopy(() =>
          this.gateway.createTask(
            token,
            org,
            projectId as string,
            request,
            `plan-application:${entity.id}:${step.key}`,
          ),
        );
        return;
      }
      case 'polis/project-role': {
        const { subject, role } = request as { subject: string; role: string };
        step.resourceId = await this.gateway.grantProjectRole(
          token,
          org,
          projectId as string,
          subject,
          role,
        );
        return;
      }
      case 'kairos/automation': {
        step.resourceId = await this.gateway.createAutomation(
          token,
          principal.sub,
          org,
          projectId as string,
          request,
        );
        return;
      }
      case 'hephaestus/task-template': {
        step.resourceId = await this.gateway.createTaskTemplate(
          token,
          principal.sub,
          org,
          projectId as string,
          request,
        );
        return;
      }
      case 'ergon/work-template': {
        step.resourceId = await this.gateway.createWorkTemplate(
          token,
          principal.sub,
          org,
          projectId as string,
          request,
        );
        return;
      }
      case 'agora/council':
      case 'kairos/workflow':
      case 'themis/policy-set': {
        const { version, ...body } = request as {
          version?: Record<string, unknown>;
        };
        await this.versioned(
          entity,
          step,
          { principal, token },
          step.type as VersionedKind,
          projectId,
          body,
          version,
        );
        return;
      }
      case 'episteme/resource': {
        const personId = await this.gateway.personOf(token, org, principal.sub);
        if (!personId) {
          throw new ApplicationError(
            "You're not a person of the organization in Polis, so you can't be the knowledge resource's steward.",
            'APPLICATION_INVALID',
          );
        }
        step.resourceId = await this.gateway.createKnowledgeResource(
          token,
          principal.sub,
          org,
          projectId as string,
          { ...request, stewards: [{ role: 'owner', personId }] },
        );
        return;
      }
      case 'proxenos/repository': {
        const { installationId, ...repository } = request as {
          installationId: string;
          name: string;
          description?: string;
          private?: boolean;
        };
        step.resourceId = await this.gateway.createRepository(
          token,
          org,
          installationId,
          repository,
          `plan-application:${entity.id}:${step.key}`,
        );
        return;
      }
      case 'proxenos/repository-link': {
        step.resourceId = await this.gateway.linkRepository(
          token,
          org,
          projectId as string,
          (request as { repositoryId: string }).repositoryId,
        );
        return;
      }
      default:
        throw new ApplicationError(
          `Initium can't apply ${step.service} ${step.type} steps.`,
          'APPLICATION_INVALID',
        );
    }
  }

  /**
   * A council, workflow or policy set, then its first version, published:
   * each recorded as it comes back, so a resume goes on from there.
   */
  private async versioned(
    entity: PlanApplicationEntity,
    step: StepRecord,
    { principal, token }: Caller,
    kind: VersionedKind,
    projectId: string | null,
    body: Record<string, unknown>,
    version: Record<string, unknown> | undefined,
  ): Promise<void> {
    const org = entity.organizationId;
    if (!step.resourceId) {
      step.resourceId = await this.gateway.createVersioned(
        token,
        principal.sub,
        org,
        kind,
        projectId,
        body,
      );
      await this.record(entity);
    }
    if (!version) return;
    if (!step.versionId) {
      step.versionId = await this.gateway.createVersionOf(
        token,
        org,
        kind,
        projectId,
        step.resourceId,
        version,
      );
      await this.record(entity);
    }
    await this.gateway.publishVersionOf(
      token,
      org,
      kind,
      projectId,
      step.resourceId,
      step.versionId,
    );
  }

  /**
   * A department, team or project; a slug Polis already has is taken over
   * when the same person created it (an earlier attempt whose answer was
   * lost), and refused otherwise.
   */
  private async createOrAdopt(
    principal: Principal,
    token: string,
    organizationId: string,
    kind: 'department' | 'team' | 'project',
    slug: string,
    create: () => Promise<{ id: string }>,
  ): Promise<string> {
    try {
      return (await create()).id;
    } catch (error) {
      if (!isUpstreamProblem(error, `${kind.toUpperCase()}_SLUG_TAKEN`)) {
        throw error;
      }
      const existing = await this.polis.findBySlug(
        token,
        organizationId,
        kind,
        slug,
      );
      if (existing?.createdBy !== principal.sub) throw error;
      return existing.id;
    }
  }

  /** Hephaestus not knowing an agent Agora just published yet: tried again a few times. */
  private async withAgentCopy<T>(call: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await call();
      } catch (error) {
        const notYet =
          isUpstreamProblem(error, 'AGENT_NOT_PUBLISHED') ||
          (error instanceof ProblemException && error.status === 404);
        if (!notYet || attempt >= this.options.agentCopyAttempts) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, this.options.agentCopyWaitMs),
        );
      }
    }
  }

  /** Saves progress, bumping the version, with the event an ending publishes. */
  @Transactional()
  private async record(
    entity: PlanApplicationEntity,
    ended?: 'plan-application.completed' | 'plan-application.stopped',
    stoppedAt?: StepRecord,
  ): Promise<void> {
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.applications.save(entity);
    if (!ended) return;
    const response = this.mapper.toResponse(entity);
    await this.events.emit({
      eventType: ended,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        applicationId: entity.id,
        planId: entity.planId,
        userId: entity.createdBy,
        projectId: response.projectId,
        taskId: response.taskId,
        stoppedAt: stoppedAt?.key ?? null,
        code: stoppedAt?.error?.code ?? null,
      },
    });
  }

  /** The caller's own, in the organization; anyone else's is a 404. */
  private async load(
    organizationId: string,
    id: string,
    principal: Principal,
  ): Promise<PlanApplicationEntity> {
    const entity = await this.applications.findOneBy({ id, organizationId });
    if (!entity || entity.createdBy !== principal.sub) {
      throw new NotFoundException(`Plan application ${id} not found`);
    }
    return entity;
  }
}

/** A person, with a token for the organization (the owners check the rest). */
function assertMember(principal: Principal, organizationId: string): void {
  if (principal.subType !== 'user') {
    throw new ForbiddenException('Only a person applies a plan.');
  }
  if (principal.organizationId !== organizationId) {
    throw new ProblemException(
      403,
      'ORGANIZATION_TOKEN_REQUIRED',
      `This needs a token for organization ${organizationId} (resource urn:aether-os:org:${organizationId} at Pistis).`,
      { organizationId },
    );
  }
}

/** What stopped a step, as its error. */
function problemOf(error: unknown): NonNullable<StepRecord['error']> {
  if (error instanceof ProblemException) {
    return {
      status: error.status,
      code: error.code,
      detail: error.message,
    };
  }
  if (error instanceof DomainError) {
    return { status: 409, code: error.code, detail: error.message };
  }
  if (error instanceof HttpException) {
    return {
      status: error.getStatus(),
      code:
        error.getStatus() === 503 ? 'UNAVAILABLE' : `HTTP_${error.getStatus()}`,
      detail: error.message,
    };
  }
  return {
    status: 500,
    code: 'INTERNAL',
    detail: 'Something went wrong here.',
  };
}

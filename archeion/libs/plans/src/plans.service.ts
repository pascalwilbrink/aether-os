import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  ArcheionEvents,
  cursorBinding,
  decodeCursor,
  encodeCursor,
  isUniqueViolation,
  ProblemException,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@archeion/core';
import { CompositionsService } from '@archeion/catalog';
import { TenancyService } from '@archeion/tenancy';

import { buildPlan, type SetupAgent } from './build-plan.js';
import { PlansMapper } from './plans.mapper.js';
import { ProvisioningPlanEntity } from './provisioning-plan.entity.js';

/**
 * Provisioning plans (`POST …/provisioning-plans`): a composition turned
 * into steps (`buildPlan`) and kept, immutable, per caller and
 * `Idempotency-Key`. Archeion applies nothing: Initium does, with the
 * person's token.
 */
@Injectable()
export class PlansService {
  constructor(
    @InjectRepository(ProvisioningPlanEntity)
    private readonly plans: Repository<ProvisioningPlanEntity>,
    private readonly compositions: CompositionsService,
    private readonly mapper: PlansMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: ArcheionEvents,
  ) {}

  /** The plan, and whether it was made now (or before, with this key). */
  async create(
    organizationId: string,
    request: ApiTypes.CreateProvisioningPlanRequest,
    idempotencyKey: string,
  ): Promise<{ plan: ApiTypes.ProvisioningPlanResponse; created: boolean }> {
    const createdBy = this.access.principal().sub;
    const before = await this.plans.findOneBy({
      organizationId,
      createdBy,
      idempotencyKey,
    });
    if (before) return { plan: this.mapper.toResponse(before), created: false };
    if (request.projectId !== undefined && request.project !== undefined) {
      throw new BadRequestException(
        'projectId or project: an existing project, or a new one.',
      );
    }
    if (
      request.setupAgentId !== undefined &&
      request.setupAgent !== undefined
    ) {
      throw new BadRequestException(
        'setupAgentId or setupAgent: an existing agent, or a new one.',
      );
    }
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);

    // Composed (reading packages from Loculus) before any transaction.
    const parameters = request.parameters ?? {};
    const { root, composition, setup } = await this.compositions.composeForPlan(
      organizationId,
      request.source,
      parameters,
    );
    const setupAgent = request.setupAgent
      ? await this.setupAgent(organizationId, request.setupAgent)
      : undefined;
    const built = buildPlan(composition, root, parameters, setup, {
      projectId: request.projectId,
      project: request.project,
      setupAgentId: request.setupAgentId,
      setupAgent,
    });
    if ('problems' in built) {
      throw new ProblemException(
        409,
        'PLAN_INVALID',
        `${root.name}@${root.version} can't be made into a plan as asked.`,
        { problems: built.problems },
      );
    }
    const entity = this.plans.create({
      id: uuidv7(),
      organizationId,
      projectId: request.projectId ?? null,
      sourceKind: root.kind,
      sourceName: root.name,
      sourceDisplayName: root.displayName,
      sourceVersionId: root.versionId,
      sourceVersion: root.version,
      parameters,
      composition: composition.nodes,
      steps: built.steps,
      files: built.files,
      inputsSha256: composition.inputsSha256,
      outputSha256: composition.outputSha256,
      idempotencyKey,
      createdBy,
      createdAt: new Date(),
    });
    try {
      await this.keep(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // The same key, at the same time: the other request made it.
      const other = await this.plans.findOneByOrFail({
        organizationId,
        createdBy,
        idempotencyKey,
      });
      return { plan: this.mapper.toResponse(other), created: false };
    }
    return { plan: this.mapper.toResponse(entity), created: true };
  }

  /** Newest first; `mine` for the caller's own. */
  async list(
    organizationId: string,
    mine: boolean,
    page: PageRequest,
  ): Promise<Page<ApiTypes.ProvisioningPlanResponse>> {
    const createdBy = mine ? this.access.principal().sub : null;
    const binding = cursorBinding({
      sort: 'createdAt',
      direction: 'DESC',
      filters: { organizationId, createdBy },
    });
    const query = this.plans
      .createQueryBuilder('plan')
      .where('plan.organizationId = :organizationId', { organizationId });
    if (createdBy) {
      query.andWhere('plan.createdBy = :createdBy', { createdBy });
    }
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(
        new Brackets((after) =>
          after
            .where('plan.createdAt < :key')
            .orWhere('(plan.createdAt = :key AND plan.id < :id)'),
        ),
        { key: new Date(position.key), id: position.id },
      );
    }
    const rows = await query
      .orderBy('plan.createdAt', 'DESC')
      .addOrderBy('plan.id', 'DESC')
      .take(page.limit + 1)
      .getMany();
    const items = rows.slice(0, page.limit);
    const last = items.at(-1);
    return {
      items: items.map((item) => this.mapper.toResponse(item)),
      nextCursor:
        rows.length > page.limit && last
          ? encodeCursor({ key: last.createdAt, id: last.id }, binding)
          : null,
    };
  }

  async findById(
    organizationId: string,
    id: string,
  ): Promise<ApiTypes.ProvisioningPlanResponse> {
    const entity = await this.plans.findOneBy({ id, organizationId });
    if (!entity) {
      throw new NotFoundException(`Provisioning plan ${id} not found`);
    }
    return this.mapper.toResponse(entity);
  }

  /**
   * The plan's own setup agent, rendered from its template: exactly one
   * Agora agent and nothing else, or `PLAN_INVALID`.
   */
  private async setupAgent(
    organizationId: string,
    asked: NonNullable<ApiTypes.CreateProvisioningPlanRequest['setupAgent']>,
  ): Promise<SetupAgent> {
    const { root, composition } = await this.compositions.composeForPlan(
      organizationId,
      asked.source,
      asked.parameters ?? {},
    );
    const [agent, ...others] = composition.resources;
    if (
      !agent ||
      others.length > 0 ||
      composition.files.length > 0 ||
      agent.service !== 'agora' ||
      agent.type !== 'agent'
    ) {
      throw new ProblemException(
        409,
        'PLAN_INVALID',
        `${root.name}@${root.version} can't be the setup agent.`,
        {
          problems: [
            {
              path: 'setupAgent.source',
              message: `${root.name}@${root.version} has to make one Agora agent and nothing else.`,
            },
          ],
        },
      );
    }
    return { origin: `${root.name}@${root.version}`, request: agent.request };
  }

  @Transactional()
  private async keep(entity: ProvisioningPlanEntity): Promise<void> {
    await this.plans.save(entity);
    await this.events.emit({
      eventType: 'provisioning-plan.created',
      aggregateId: entity.id,
      aggregateVersion: 1,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        planId: entity.id,
        sourceKind: entity.sourceKind,
        sourceName: entity.sourceName,
        sourceVersionId: entity.sourceVersionId,
        sourceVersion: entity.sourceVersion,
        steps: entity.steps.length,
        files: entity.files.length,
        inputsSha256: entity.inputsSha256,
        createdBy: entity.createdBy,
      },
    });
  }
}

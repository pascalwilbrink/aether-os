import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  mapPage,
  ThemisEvents,
  Transactional,
  ValidationProblemException,
  FieldErrorCode,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@themis/core';
import { TenancyService } from '@themis/tenancy';

import type { CreatePolicySetRequest } from './dto/create-policy-set.request.js';
import type { PolicySetResponse } from './dto/policy-set.response.js';
import type { UpdatePolicySetRequest } from './dto/update-policy-set.request.js';
import { PolicySetEntity } from './policy-set.entity.js';
import { PolicySetArchivedError } from './policy-set.errors.js';
import { PolicySetMapper } from './policy-set.mapper.js';

/** What the bundle needs of a set (`BundlesService`). */
export interface PolicySetScopeState {
  id: string;
  organizationId: string;
  scope: PolicySetEntity['scope'];
  projectId: string | null;
  status: PolicySetEntity['status'];
  publishedVersionId: string | null;
}

/**
 * Policy sets. Routes need `org:read`; on top of it, organization and agent
 * sets need `org:policy:write` to change, project sets `project:read` to
 * read and `policy:write` to change, in their project (Krepis's
 * `AccessControl`). Writes need an active organization and project
 * (Polis). Every change bumps the set's `version` and publishes an event in
 * its transaction.
 */
@Injectable()
export class PolicySetsService {
  constructor(
    @InjectRepository(PolicySetEntity)
    private readonly sets: Repository<PolicySetEntity>,
    private readonly mapper: PolicySetMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: ThemisEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    dto: CreatePolicySetRequest,
  ): Promise<PolicySetResponse> {
    if ((dto.scope === 'project') !== (dto.projectId !== undefined)) {
      throw new ValidationProblemException([
        {
          pointer: '/projectId',
          parameter: null,
          code: FieldErrorCode.INVALID,
          detail:
            dto.scope === 'project'
              ? 'A project set needs its projectId.'
              : `A ${dto.scope} set has no projectId.`,
        },
      ]);
    }
    const entity = this.mapper.toEntity(
      dto,
      organizationId,
      this.access.principal().sub,
      new Date(),
    );
    await this.assertWritable(entity);
    await this.sets.insert(entity);
    await this.events.emit({
      eventType: 'policy-set.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId: entity.projectId,
      payload: {
        policySetId: entity.id,
        scope: entity.scope,
        projectId: entity.projectId,
        name: entity.name,
        createdBy: entity.createdBy,
        createdAt: entity.createdAt.toISOString(),
      },
    });

    return this.mapper.toResponse(entity);
  }

  /**
   * Without a project, the organization's `organization` and `agent` sets;
   * with one, that project's (404 unless the caller may read it).
   */
  async list(
    organizationId: string,
    query: PageRequest & { projectId?: string },
  ): Promise<Page<PolicySetResponse>> {
    if (query.projectId) {
      this.access.assertProjectPermission(query.projectId, 'project:read');
    }
    const entities = await findPage(
      this.sets,
      {
        where: query.projectId
          ? { organizationId, projectId: query.projectId }
          : { organizationId, scope: ['organization', 'agent'] },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      query,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetResponse> {
    return this.mapper.toResponse(
      await this.readable(organizationId, policySetId),
    );
  }

  @Transactional()
  async update(
    organizationId: string,
    policySetId: string,
    dto: UpdatePolicySetRequest,
  ): Promise<PolicySetResponse> {
    const entity = await this.lockForChange(organizationId, policySetId);
    assertIfMatch(entity.version, `Policy set ${policySetId}`);
    entity.name = dto.name;
    entity.description = dto.description;
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'policy-set.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId: entity.projectId,
      payload: { policySetId: entity.id, name: entity.name },
    });

    return this.mapper.toResponse(entity);
  }

  /** Archiving is final and idempotent. */
  @Transactional()
  async archive(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetResponse> {
    const entity = await this.load(organizationId, policySetId, true);
    this.assertMayWrite(entity);
    assertIfMatch(entity.version, `Policy set ${policySetId}`);
    if (entity.status === 'archived') {
      return this.mapper.toResponse(entity);
    }
    await this.assertWritable(entity);
    entity.status = 'archived';
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'policy-set.archived',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId: entity.projectId,
      payload: { policySetId: entity.id },
    });

    return this.mapper.toResponse(entity);
  }

  /** For reads of a set's versions: the set, if the caller may read it. */
  async readable(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetEntity> {
    const entity = await this.load(organizationId, policySetId);
    if (entity.projectId) {
      this.access.assertProjectPermission(entity.projectId, 'project:read');
    }
    return entity;
  }

  /**
   * The set, without asking whether the caller may read it: for platform
   * services (Agora's pin check). Another organization's is null.
   */
  async forPlatform(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetEntity | null> {
    return this.sets.findOneBy({ id: policySetId, organizationId });
  }

  /**
   * For checking a version: the set, if the caller may change it (without
   * asking Polis or locking: a check changes nothing).
   */
  async writableForCheck(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetEntity> {
    const entity = await this.load(organizationId, policySetId);
    this.assertMayWrite(entity);
    return entity;
  }

  /**
   * For changes to a set and its versions: the caller may change it, its
   * organization (and project) accept writes, and it's active
   * (`POLICY_SET_ARCHIVED`). Locks the set's row until the caller's
   * transaction ends, which serializes version numbering and publishing.
   */
  @Transactional()
  async lockForChange(
    organizationId: string,
    policySetId: string,
  ): Promise<PolicySetEntity> {
    const entity = await this.load(organizationId, policySetId, true);
    this.assertMayWrite(entity);
    await this.assertWritable(entity);
    if (entity.status !== 'active') {
      throw new PolicySetArchivedError(policySetId);
    }
    return entity;
  }

  /**
   * Saves one change to a set locked with `lockForChange` (its published
   * version, if given), bumping its version: the change's event's
   * `aggregateVersion`.
   */
  @Transactional()
  async recordChange(
    entity: PolicySetEntity,
    publishedVersionId?: string | null,
  ): Promise<number> {
    if (publishedVersionId !== undefined) {
      entity.publishedVersionId = publishedVersionId;
    }
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.sets.save(entity);
    return entity.version;
  }

  /** Every set, for the bundle's scopes. */
  async scopeStates(): Promise<PolicySetScopeState[]> {
    return this.sets.find({
      select: {
        id: true,
        organizationId: true,
        scope: true,
        projectId: true,
        status: true,
        publishedVersionId: true,
      },
      order: { id: 'ASC' },
    });
  }

  /** 403 unless the caller may change this set. */
  private assertMayWrite(entity: PolicySetEntity): void {
    if (entity.projectId) {
      this.access.assertProjectPermission(entity.projectId, 'policy:write');
      return;
    }
    if (!this.access.hasOrganizationPermission('org:policy:write')) {
      throw new ForbiddenException('Missing permission org:policy:write');
    }
  }

  /** The caller may write it, and Polis says its tenant takes writes. */
  private async assertWritable(entity: PolicySetEntity): Promise<void> {
    this.assertMayWrite(entity);
    if (entity.projectId) {
      await this.tenancy.assertProjectAcceptsWrites(
        entity.organizationId,
        entity.projectId,
      );
    } else {
      await this.tenancy.assertOrganizationAcceptsWrites(entity.organizationId);
    }
  }

  /** Scoped to the organization: another organization's set is a 404. */
  private async load(
    organizationId: string,
    policySetId: string,
    forUpdate = false,
  ): Promise<PolicySetEntity> {
    const entity = await this.sets.findOne({
      where: { id: policySetId, organizationId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Policy set ${policySetId} not found`);
    }
    return entity;
  }
}

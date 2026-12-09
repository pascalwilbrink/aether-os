import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  isUniqueViolation,
  mapPage,
  ThemisEvents,
  Transactional,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@themis/core';
import { RegoToolchain } from '@themis/rego';

import type { PolicyCheckResponse } from './dto/policy-check.response.js';
import type { PolicySetVersionRequest } from './dto/policy-set-version.request.js';
import type { PolicySetVersionResponse } from './dto/policy-set-version.response.js';
import { nextPolicySetVersionStatus } from './policy-set-transitions.js';
import { PolicySetVersionEntity } from './policy-set-version.entity.js';
import { PolicySetVersionMapper } from './policy-set-version.mapper.js';
import {
  InvalidPolicySetVersionTransitionError,
  PolicyCheckFailedError,
  PolicySetVersionConflictError,
  PolicySetVersionNotDraftError,
  PolicySetVersionNotPinnableError,
} from './policy-set.errors.js';
import { PolicySetsService } from './policy-sets.service.js';
import { assertVersionContent } from './version-content.js';

/** What the bundle needs of a version (`BundlesService`). */
export interface BundledVersionHeader {
  id: string;
  policySetId: string;
  organizationId: string;
  version: number;
}

/**
 * A set's versions: drafts change, publishing checks them with OPA first
 * (`RegoToolchain`). Numbering and publishing lock the set's row
 * (`PolicySetsService.lockForChange`), so concurrent requests for one set
 * take turns: numbers are gapless and only one version is published.
 */
@Injectable()
export class PolicySetVersionsService {
  constructor(
    @InjectRepository(PolicySetVersionEntity)
    private readonly versions: Repository<PolicySetVersionEntity>,
    private readonly mapper: PolicySetVersionMapper,
    private readonly sets: PolicySetsService,
    private readonly access: AccessControl,
    private readonly rego: RegoToolchain,
    private readonly events: ThemisEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    policySetId: string,
    dto: PolicySetVersionRequest,
  ): Promise<PolicySetVersionResponse> {
    assertVersionContent(dto);
    const set = await this.sets.lockForChange(organizationId, policySetId);
    const current = await this.versions.maximum('version', { policySetId });
    const entity = this.mapper.toEntity(
      dto,
      { organizationId, policySetId },
      (current ?? 0) + 1,
      this.access.principal().sub,
      new Date(),
    );
    try {
      // TypeORM's insert types don't take jsonb columns typed as interfaces.
      await this.versions.insert(
        entity as Parameters<Repository<PolicySetVersionEntity>['insert']>[0],
      );
    } catch (error) {
      // Can't happen while the set is locked; the constraint is the backstop.
      if (isUniqueViolation(error)) {
        throw new PolicySetVersionConflictError(policySetId, entity.version);
      }
      throw error;
    }
    await this.events.emit({
      eventType: 'policy-set-version.created',
      aggregateId: policySetId,
      aggregateVersion: await this.sets.recordChange(set),
      organizationId,
      projectId: set.projectId,
      payload: {
        policySetId,
        policySetVersionId: entity.id,
        version: entity.version,
      },
    });

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    policySetId: string,
    page: PageRequest,
  ): Promise<Page<PolicySetVersionResponse>> {
    await this.sets.readable(organizationId, policySetId);
    const entities = await findPage(
      this.versions,
      { where: { policySetId }, sortBy: 'version', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    policySetId: string,
    versionId: string,
  ): Promise<PolicySetVersionResponse> {
    await this.sets.readable(organizationId, policySetId);
    return this.mapper.toResponse(await this.load(policySetId, versionId));
  }

  /** Replaces a draft's modules and params. */
  @Transactional()
  async update(
    organizationId: string,
    policySetId: string,
    versionId: string,
    dto: PolicySetVersionRequest,
  ): Promise<PolicySetVersionResponse> {
    assertVersionContent(dto);
    await this.sets.lockForChange(organizationId, policySetId);
    const entity = await this.load(policySetId, versionId, true);
    assertIfMatch(entity.revision, `Policy set version ${versionId}`);
    if (entity.status !== 'draft') {
      throw new PolicySetVersionNotDraftError(entity.id, entity.status);
    }
    entity.modules = dto.modules;
    entity.params = dto.params;
    entity.updatedAt = new Date();
    await this.versions.save(entity);

    return this.mapper.toResponse(entity);
  }

  /** The checks publishing runs, without publishing. */
  async check(
    organizationId: string,
    policySetId: string,
    versionId: string,
  ): Promise<PolicyCheckResponse> {
    await this.sets.writableForCheck(organizationId, policySetId);
    const entity = await this.load(policySetId, versionId);
    const problems = await this.rego.check(entity.modules, entity.params);
    return { passed: problems.length === 0, problems };
  }

  /**
   * Checks a draft, publishes it and deprecates the set's previously
   * published version, in one transaction. Publishing the published
   * version returns it unchanged.
   */
  @Transactional()
  async publish(
    organizationId: string,
    policySetId: string,
    versionId: string,
  ): Promise<PolicySetVersionResponse> {
    const set = await this.sets.lockForChange(organizationId, policySetId);
    const version = await this.load(policySetId, versionId, true);
    assertIfMatch(version.revision, `Policy set version ${versionId}`);
    const next = nextPolicySetVersionStatus(version.status, 'publish');
    if (!next) {
      throw new InvalidPolicySetVersionTransitionError(
        version.id,
        version.status,
        'published',
      );
    }
    if (next === version.status) {
      return this.mapper.toResponse(version);
    }
    const problems = await this.rego.check(version.modules, version.params);
    if (problems.length > 0) {
      throw new PolicyCheckFailedError(problems);
    }

    const previousVersionId = set.publishedVersionId;
    if (previousVersionId) {
      const previous = await this.load(policySetId, previousVersionId, true);
      previous.status = 'deprecated';
      previous.updatedAt = new Date();
      await this.versions.save(previous);
    }
    const now = new Date();
    version.status = next;
    version.publishedAt = now;
    version.updatedAt = now;
    await this.versions.save(version);

    await this.events.emit({
      eventType: 'policy-set-version.published',
      aggregateId: policySetId,
      aggregateVersion: await this.sets.recordChange(set, version.id),
      organizationId,
      projectId: set.projectId,
      payload: {
        policySetId,
        policySetVersionId: version.id,
        version: version.version,
        scope: set.scope,
        previousVersionId,
      },
    });
    if (previousVersionId) {
      await this.events.emit({
        eventType: 'policy-set-version.deprecated',
        aggregateId: policySetId,
        aggregateVersion: await this.sets.recordChange(set),
        organizationId,
        projectId: set.projectId,
        payload: {
          policySetId,
          policySetVersionId: previousVersionId,
          scope: set.scope,
        },
      });
    }

    return this.mapper.toResponse(version);
  }

  /**
   * Deprecates the published version: the set stops applying until another
   * is published. Deprecating a deprecated version returns it unchanged.
   */
  @Transactional()
  async deprecate(
    organizationId: string,
    policySetId: string,
    versionId: string,
  ): Promise<PolicySetVersionResponse> {
    const set = await this.sets.lockForChange(organizationId, policySetId);
    const version = await this.load(policySetId, versionId, true);
    assertIfMatch(version.revision, `Policy set version ${versionId}`);
    const next = nextPolicySetVersionStatus(version.status, 'deprecate');
    if (!next) {
      throw new InvalidPolicySetVersionTransitionError(
        version.id,
        version.status,
        'deprecated',
      );
    }
    if (next === version.status) {
      return this.mapper.toResponse(version);
    }
    version.status = next;
    version.updatedAt = new Date();
    await this.versions.save(version);
    await this.events.emit({
      eventType: 'policy-set-version.deprecated',
      aggregateId: policySetId,
      aggregateVersion: await this.sets.recordChange(
        set,
        set.publishedVersionId === version.id ? null : undefined,
      ),
      organizationId,
      projectId: set.projectId,
      payload: {
        policySetId,
        policySetVersionId: version.id,
        scope: set.scope,
      },
    });

    return this.mapper.toResponse(version);
  }

  /**
   * Whether an agent version may pin this version (Agora asks, with its own
   * token): the published version of one of the organization's active
   * `agent` sets. Anything else, another organization's version or one that
   * doesn't exist included, is `POLICY_SET_VERSION_NOT_PINNABLE`. A version
   * deprecated after it was pinned stays in the bundle, so pins keep working.
   */
  async assertPinnable(
    organizationId: string,
    versionId: string,
  ): Promise<void> {
    const version = await this.versions.findOneBy({
      id: versionId,
      organizationId,
    });
    const set =
      version &&
      (await this.sets.forPlatform(organizationId, version.policySetId));
    if (!version || !set) {
      throw new PolicySetVersionNotPinnableError(
        versionId,
        'the organization has no such version',
      );
    }
    if (set.scope !== 'agent') {
      throw new PolicySetVersionNotPinnableError(
        versionId,
        `its set is scoped to the ${set.scope}, so it applies already`,
      );
    }
    if (set.status !== 'active') {
      throw new PolicySetVersionNotPinnableError(
        versionId,
        'its set is archived',
      );
    }
    if (version.status !== 'published') {
      throw new PolicySetVersionNotPinnableError(
        versionId,
        `it is ${version.status}, not published`,
      );
    }
  }

  /** Every published and deprecated version's identity, for the bundle. */
  async bundledHeaders(): Promise<BundledVersionHeader[]> {
    return this.versions.find({
      select: {
        id: true,
        policySetId: true,
        organizationId: true,
        version: true,
      },
      where: { status: In(['published', 'deprecated']) },
      order: { id: 'ASC' },
    });
  }

  /** The content of the given versions (published or deprecated: immutable). */
  async bundledContents(
    versionIds: readonly string[],
  ): Promise<Pick<PolicySetVersionEntity, 'id' | 'modules' | 'params'>[]> {
    if (versionIds.length === 0) {
      return [];
    }
    return this.versions.find({
      select: { id: true, modules: true, params: true },
      where: {
        id: In([...versionIds]),
        status: In(['published', 'deprecated']),
      },
      order: { id: 'ASC' },
    });
  }

  /** Scoped to the set: another set's version is a 404. */
  private async load(
    policySetId: string,
    versionId: string,
    forUpdate = false,
  ): Promise<PolicySetVersionEntity> {
    const entity = await this.versions.findOne({
      where: { id: versionId, policySetId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Policy set version ${versionId} not found`);
    }
    return entity;
  }
}

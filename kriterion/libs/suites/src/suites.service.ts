import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  KriterionEvents,
  mapPage,
  Transactional,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@kriterion/core';
import { TenancyService } from '@kriterion/tenancy';

import type { CreateSuiteRequest } from './dto/create-suite.request.js';
import type { SuiteResponse } from './dto/suite.response.js';
import type { UpdateSuiteRequest } from './dto/update-suite.request.js';
import { SuiteEntity } from './suite.entity.js';
import { SuiteArchivedError } from './suite.errors.js';
import { SuiteMapper } from './suite.mapper.js';

/**
 * Suites: an organization's cases for offline evaluations, in versions
 * (`SuiteVersionsService`). The routes check the permissions (`org:read`
 * to read, `org:evaluator:write` to change); writes need an active
 * organization (Polis). Every change bumps the suite's `version` and
 * publishes an event in its transaction.
 */
@Injectable()
export class SuitesService {
  constructor(
    @InjectRepository(SuiteEntity)
    private readonly suites: Repository<SuiteEntity>,
    private readonly mapper: SuiteMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    dto: CreateSuiteRequest,
    sourceCommandId: string | null = null,
  ): Promise<SuiteResponse> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    const entity = this.mapper.toEntity(
      dto,
      organizationId,
      this.access.principal().sub,
      new Date(),
      sourceCommandId,
    );
    await this.suites.insert(entity);
    await this.events.emit({
      eventType: 'suite.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: {
        suiteId: entity.id,
        name: entity.name,
        createdBy: entity.createdBy,
        createdAt: entity.createdAt.toISOString(),
      },
    });

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<SuiteResponse>> {
    const entities = await findPage(
      this.suites,
      { where: { organizationId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  /** The suite a `suite.create-from-tasks` command made, or null. */
  async bySourceCommand(
    organizationId: string,
    commandId: string,
  ): Promise<SuiteResponse | null> {
    const entity = await this.suites.findOneBy({
      organizationId,
      sourceCommandId: commandId,
    });
    return entity ? this.mapper.toResponse(entity) : null;
  }

  async findById(
    organizationId: string,
    suiteId: string,
  ): Promise<SuiteResponse> {
    return this.mapper.toResponse(await this.load(organizationId, suiteId));
  }

  @Transactional()
  async update(
    organizationId: string,
    suiteId: string,
    dto: UpdateSuiteRequest,
  ): Promise<SuiteResponse> {
    const entity = await this.lockForChange(organizationId, suiteId);
    assertIfMatch(entity.version, `Suite ${suiteId}`);
    entity.name = dto.name;
    entity.description = dto.description;
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'suite.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: { suiteId: entity.id, name: entity.name },
    });

    return this.mapper.toResponse(entity);
  }

  /** Archiving is final and idempotent. */
  @Transactional()
  async archive(
    organizationId: string,
    suiteId: string,
  ): Promise<SuiteResponse> {
    const entity = await this.load(organizationId, suiteId, true);
    assertIfMatch(entity.version, `Suite ${suiteId}`);
    if (entity.status === 'archived') {
      return this.mapper.toResponse(entity);
    }
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    entity.status = 'archived';
    await this.recordChange(entity);
    await this.events.emit({
      eventType: 'suite.archived',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: { suiteId: entity.id },
    });

    return this.mapper.toResponse(entity);
  }

  /** 404 unless it's the organization's. */
  async assertExists(
    organizationId: string,
    suiteId: string,
  ): Promise<SuiteEntity> {
    return this.load(organizationId, suiteId);
  }

  /**
   * For new versions: the organization accepts writes, and the suite is
   * active (`SUITE_ARCHIVED`). Locks its row until the caller's transaction
   * ends, which serializes version numbering.
   */
  @Transactional()
  async lockForChange(
    organizationId: string,
    suiteId: string,
  ): Promise<SuiteEntity> {
    const entity = await this.load(organizationId, suiteId, true);
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    if (entity.status !== 'active') {
      throw new SuiteArchivedError(suiteId);
    }
    return entity;
  }

  /**
   * Saves one change to a suite locked with `lockForChange` (its latest
   * version, if given), bumping its version: the change's event's
   * `aggregateVersion`.
   */
  @Transactional()
  async recordChange(
    entity: SuiteEntity,
    latestVersion?: number,
  ): Promise<number> {
    if (latestVersion !== undefined) {
      entity.latestVersion = latestVersion;
    }
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.suites.save(entity);
    return entity.version;
  }

  /** Scoped to the organization: another organization's suite is a 404. */
  private async load(
    organizationId: string,
    suiteId: string,
    forUpdate = false,
  ): Promise<SuiteEntity> {
    const entity = await this.suites.findOne({
      where: { id: suiteId, organizationId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Suite ${suiteId} not found`);
    }
    return entity;
  }
}

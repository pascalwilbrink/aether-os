import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  findPage,
  isUniqueViolation,
  mapPage,
  PolisEvents,
  Transactional,
  type Page,
  type PageRequest,
  AccessControl,
  assertIfMatch,
} from '@polis/core';

import type { CreateOrganizationRequest } from './dto/create-organization.request.js';
import type { InvitationSettingsRequest } from './dto/invitation-settings.request.js';
import type { SecuritySettingsRequest } from './dto/security-settings.request.js';
import type { OrganizationSettingsResponse } from './dto/organization-settings.response.js';
import type { OrganizationResponse } from './dto/organization.response.js';
import {
  invitationSettingsOf,
  securitySettingsOf,
} from './organization-settings.js';
import {
  nextOrganizationStatus,
  organizationAcceptsWrites,
  type OrganizationAction,
} from './organization-transitions.js';
import { OrganizationEntity } from './organization.entity.js';
import {
  OrganizationSlugTakenError,
  OrganizationSuspendedError,
} from './organization.errors.js';
import { OrganizationMapper } from './organization.mapper.js';

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    private readonly mapper: OrganizationMapper,
    private readonly events: PolisEvents,
    private readonly access: AccessControl,
  ) {}

  @Transactional()
  async create(dto: CreateOrganizationRequest): Promise<OrganizationResponse> {
    const caller = this.access.principal();
    // People found organizations (and become their owner, see
    // FoundersService); platform services need platform:manage.
    if (
      caller.subType === 'service_account' ||
      (caller.subType === 'service' &&
        !this.access.hasPlatformPermission('platform:manage'))
    ) {
      throw new ForbiddenException(
        'Only people and platform operators create organizations',
      );
    }
    const entity = this.mapper.toEntity(dto, caller.sub, new Date());
    try {
      await this.organizations.insert(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new OrganizationSlugTakenError(dto.slug);
      }
      throw error;
    }
    await this.events.emit({
      eventType: 'organization.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.id,
      payload: { organizationId: entity.id, slug: entity.slug },
    });

    return this.mapper.toResponse(entity);
  }

  async list(page: PageRequest): Promise<Page<OrganizationResponse>> {
    const entities = await findPage(
      this.organizations,
      { where: {}, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(id: string): Promise<OrganizationResponse> {
    return this.mapper.toResponse(await this.load(id));
  }

  /** Only the caller's own organization, or any for platform readers. */
  async findBySlug(slug: string): Promise<OrganizationResponse> {
    const entity = await this.organizations.findOneBy({ slug });
    const caller = this.access.principal();
    if (
      !entity ||
      (entity.id !== caller.organizationId &&
        !this.access.hasPlatformPermission('platform:read'))
    ) {
      throw new NotFoundException(`Organization "${slug}" not found`);
    }

    return this.mapper.toResponse(entity);
  }

  suspend(id: string): Promise<OrganizationResponse> {
    return this.apply(id, 'suspend');
  }

  activate(id: string): Promise<OrganizationResponse> {
    return this.apply(id, 'activate');
  }

  /** Names and slugs by ID, for showing organizations next to other data. */
  async summaries(
    ids: readonly string[],
  ): Promise<Map<string, { name: string; slug: string }>> {
    const entities = ids.length
      ? await this.organizations.find({
          where: { id: In([...new Set(ids)]) },
          select: { id: true, name: true, slug: true },
        })
      : [];
    return new Map(
      entities.map((entity) => [
        entity.id,
        { name: entity.name, slug: entity.slug },
      ]),
    );
  }

  async settings(id: string): Promise<OrganizationSettingsResponse> {
    return settingsResponse(await this.load(id));
  }

  /**
   * Replaces the invitation settings: owners only (`403`), `If-Match` with
   * the organization's version. A change is a new version and
   * `organization-settings.updated`, whose local handler (persons) applies
   * pending invitations in this transaction when verification is turned
   * off.
   */
  @Transactional()
  async updateInvitationSettings(
    id: string,
    dto: InvitationSettingsRequest,
  ): Promise<OrganizationSettingsResponse> {
    if (!this.access.principal().organizationRoles.includes('owner')) {
      throw new ForbiddenException('Only owners change invitation settings');
    }
    await this.assertAcceptsWrites(id);
    const entity = await this.load(id, true);
    assertIfMatch(entity.version, `Organization ${id}`);
    const before = invitationSettingsOf(entity.settings);
    if (before.requireVerifiedEmail === dto.requireVerifiedEmail) {
      return settingsResponse(entity);
    }
    entity.settings = {
      ...entity.settings,
      invitations: {
        ...entity.settings.invitations,
        requireVerifiedEmail: dto.requireVerifiedEmail,
      },
    };
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.organizations.save(entity);
    await this.events.emit({
      eventType: 'organization-settings.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.id,
      payload: {
        organizationId: entity.id,
        changed: ['invitations.requireVerifiedEmail'],
        invitations: invitationSettingsOf(entity.settings),
        security: securitySettingsOf(entity.settings),
      },
    });

    return settingsResponse(entity);
  }

  /**
   * Replaces the security settings (`../docs/mfa.md`, Requiring it): owners
   * only (`403`), `If-Match` with the organization's version. A change is a
   * new version and `organization-settings.updated`; Pistis reads the
   * setting whenever it issues one of the organization's tokens.
   */
  @Transactional()
  async updateSecuritySettings(
    id: string,
    dto: SecuritySettingsRequest,
  ): Promise<OrganizationSettingsResponse> {
    if (!this.access.principal().organizationRoles.includes('owner')) {
      throw new ForbiddenException('Only owners change security settings');
    }
    await this.assertAcceptsWrites(id);
    const entity = await this.load(id, true);
    assertIfMatch(entity.version, `Organization ${id}`);
    if (securitySettingsOf(entity.settings).requireMfa === dto.requireMfa) {
      return settingsResponse(entity);
    }
    entity.settings = {
      ...entity.settings,
      security: { ...entity.settings.security, requireMfa: dto.requireMfa },
    };
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.organizations.save(entity);
    await this.events.emit({
      eventType: 'organization-settings.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.id,
      payload: {
        organizationId: entity.id,
        changed: ['security.requireMfa'],
        invitations: invitationSettingsOf(entity.settings),
        security: securitySettingsOf(entity.settings),
      },
    });
    return settingsResponse(entity);
  }

  /**
   * What applying an invitation needs to know of the organization: whether
   * it accepts writes now and its invitation settings; null if it doesn't
   * exist.
   */
  async invitationPolicy(
    id: string,
  ): Promise<{ acceptsWrites: boolean; requireVerifiedEmail: boolean } | null> {
    const entity = await this.organizations.findOneBy({ id });
    if (!entity) {
      return null;
    }
    return {
      acceptsWrites: organizationAcceptsWrites(entity.status),
      ...invitationSettingsOf(entity.settings),
    };
  }

  /** For reads of an organization's resources: 404 unless it exists. */
  async assertExists(id: string): Promise<void> {
    if (!(await this.organizations.existsBy({ id }))) {
      throw this.notFound(id);
    }
  }

  /**
   * For writes to an organization's resources: 404 unless it exists, and
   * `ORGANIZATION_SUSPENDED` unless it's active. Holds a shared lock until the
   * caller's transaction ends, so the organization can't be suspended halfway
   * through the write.
   */
  @Transactional()
  async assertAcceptsWrites(id: string): Promise<void> {
    const entity = await this.organizations.findOne({
      where: { id },
      lock: { mode: 'pessimistic_read' },
    });
    if (!entity) {
      throw this.notFound(id);
    }
    if (!organizationAcceptsWrites(entity.status)) {
      throw new OrganizationSuspendedError(id);
    }
  }

  @Transactional()
  private async apply(
    id: string,
    action: OrganizationAction,
  ): Promise<OrganizationResponse> {
    const entity = await this.load(id, true);
    assertIfMatch(entity.version, `Organization ${id}`);
    const next = nextOrganizationStatus(entity.status, action);
    if (next !== entity.status) {
      entity.status = next;
      entity.updatedAt = new Date();
      entity.version += 1;
      await this.organizations.save(entity);
      await this.events.emit({
        eventType:
          next === 'suspended'
            ? 'organization.suspended'
            : 'organization.reactivated',
        aggregateId: entity.id,
        aggregateVersion: entity.version,
        organizationId: entity.id,
        payload: { organizationId: entity.id, reason: null },
      });
    }

    return this.mapper.toResponse(entity);
  }

  private async load(
    id: string,
    forUpdate = false,
  ): Promise<OrganizationEntity> {
    const entity = await this.organizations.findOne({
      where: { id },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw this.notFound(id);
    }

    return entity;
  }

  private notFound(id: string): NotFoundException {
    return new NotFoundException(`Organization ${id} not found`);
  }
}

function settingsResponse(
  entity: OrganizationEntity,
): OrganizationSettingsResponse {
  return {
    organizationId: entity.id,
    invitations: invitationSettingsOf(entity.settings),
    security: securitySettingsOf(entity.settings),
    version: entity.version,
  };
}

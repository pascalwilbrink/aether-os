import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, type Repository } from 'typeorm';

import {
  AccessControl,
  type ApiTypes,
  findPage,
  mapPage,
  PistisEvents,
  Transactional,
  type Page,
  type PageRequest,
} from '@pistis/core';

import { hashApiKey, looksLikeApiKey, newApiKey } from './api-key-secret.js';
import { ApiKeyEntity } from './api-key.entity.js';
import type { ApiKeyResponse } from './dto/api-key.response.js';
import type { CreateApiKeyRequest } from './dto/create-api-key.request.js';
import type { CreateServiceAccountRequest } from './dto/create-service-account.request.js';
import type { CreatedApiKeyResponse } from './dto/created-api-key.response.js';
import type { ServiceAccountResponse } from './dto/service-account.response.js';
import { ServiceAccountEntity } from './service-account.entity.js';
import { ServiceAccountMapper } from './service-account.mapper.js';
import { ServiceAccountDisabledError } from './service-accounts.errors.js';

/** Who a token is for, once an API key or an exchange checked out. */
export interface ServiceAccountIdentity {
  serviceAccountId: string;
  organizationId: string;
}

/** A service account through one of its keys, with what the key limits (docs/agent-calls.md). */
export interface ApiKeyIdentity extends ServiceAccountIdentity {
  /** The key, issued as `api_key_id`: its budget in Pylon (docs/agent-calls.md). */
  apiKeyId: string;
  projectId: string | null;
  agentIds: string[] | null;
}

/**
 * Service accounts and their API keys (docs/identity.md, Principals). The
 * organization in the route is checked by Krepis's guard (the token's
 * organization), and every lookup is scoped to it, so another
 * organization's service account is a 404.
 */
@Injectable()
export class ServiceAccountsService {
  constructor(
    @InjectRepository(ServiceAccountEntity)
    private readonly accounts: Repository<ServiceAccountEntity>,
    @InjectRepository(ApiKeyEntity)
    private readonly keys: Repository<ApiKeyEntity>,
    private readonly mapper: ServiceAccountMapper,
    private readonly access: AccessControl,
    private readonly events: PistisEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    dto: CreateServiceAccountRequest,
  ): Promise<ServiceAccountResponse> {
    const entity = this.mapper.toEntity(
      dto,
      organizationId,
      this.access.principal().sub,
      new Date(),
    );
    await this.accounts.insert(entity);
    await this.emitAccount('service-account.created', entity);
    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<ServiceAccountResponse>> {
    const entities = await findPage(
      this.accounts,
      { where: { organizationId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    serviceAccountId: string,
  ): Promise<ServiceAccountResponse> {
    return this.mapper.toResponse(
      await this.load(organizationId, serviceAccountId),
    );
  }

  /** Idempotent. */
  disable(organizationId: string, serviceAccountId: string) {
    return this.setStatus(organizationId, serviceAccountId, 'disabled');
  }

  /** Idempotent. */
  enable(organizationId: string, serviceAccountId: string) {
    return this.setStatus(organizationId, serviceAccountId, 'active');
  }

  /** A new key; the key itself is only in this response. */
  @Transactional()
  async createApiKey(
    organizationId: string,
    serviceAccountId: string,
    dto: CreateApiKeyRequest,
  ): Promise<CreatedApiKeyResponse> {
    const account = await this.load(organizationId, serviceAccountId, true);
    if (account.status !== 'active') {
      throw new ServiceAccountDisabledError(serviceAccountId);
    }
    const { key, prefix, hash } = newApiKey();
    const entity = this.mapper.apiKeyToEntity(
      {
        serviceAccountId,
        name: dto.name,
        prefix,
        keyHash: hash,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        projectId: dto.projectId ?? null,
        agentIds: dto.agentIds ? [...new Set(dto.agentIds)] : null,
        createdBy: this.access.principal().sub,
      },
      new Date(),
    );
    await this.keys.insert(entity);
    await this.emitApiKey('api-key.created', organizationId, entity, 1);
    const response: ApiTypes.ApiKeyResponse =
      this.mapper.apiKeyToResponse(entity);
    return { ...response, key };
  }

  async listApiKeys(
    organizationId: string,
    serviceAccountId: string,
    page: PageRequest,
  ): Promise<Page<ApiKeyResponse>> {
    await this.load(organizationId, serviceAccountId);
    const entities = await findPage(
      this.keys,
      { where: { serviceAccountId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.apiKeyToResponse(entity));
  }

  @Transactional()
  async revokeApiKey(
    organizationId: string,
    serviceAccountId: string,
    apiKeyId: string,
  ): Promise<void> {
    await this.load(organizationId, serviceAccountId);
    const key = await this.keys.findOneBy({ id: apiKeyId, serviceAccountId });
    const result = key
      ? await this.keys.delete({ id: apiKeyId, serviceAccountId })
      : undefined;
    if (!key || !result?.affected) {
      throw new NotFoundException(`API key ${apiKeyId} not found`);
    }
    await this.emitApiKey('api-key.revoked', organizationId, key, 2);
  }

  /**
   * The active service account an API key belongs to, or null (unknown,
   * revoked, expired, or the account is disabled). Records its use.
   */
  async authenticateApiKey(key: string): Promise<ApiKeyIdentity | null> {
    if (!looksLikeApiKey(key)) {
      return null;
    }
    const now = new Date();
    const entity = await this.keys.findOne({
      where: [
        { keyHash: hashApiKey(key), expiresAt: IsNull() },
        { keyHash: hashApiKey(key), expiresAt: MoreThan(now) },
      ],
      relations: { serviceAccount: true },
    });
    if (!entity?.serviceAccount || entity.serviceAccount.status !== 'active') {
      return null;
    }
    await this.keys.update({ id: entity.id }, { lastUsedAt: now });
    return {
      serviceAccountId: entity.serviceAccountId,
      organizationId: entity.serviceAccount.organizationId,
      apiKeyId: entity.id,
      projectId: entity.projectId,
      agentIds: entity.agentIds,
    };
  }

  /** An active service account by ID (for token exchange), or null. */
  async findActive(
    serviceAccountId: string,
  ): Promise<ServiceAccountIdentity | null> {
    const entity = await this.accounts.findOneBy({
      id: serviceAccountId,
      status: 'active',
    });
    return entity
      ? { serviceAccountId: entity.id, organizationId: entity.organizationId }
      : null;
  }

  @Transactional()
  private async setStatus(
    organizationId: string,
    serviceAccountId: string,
    status: ServiceAccountEntity['status'],
  ): Promise<ServiceAccountResponse> {
    const entity = await this.load(organizationId, serviceAccountId, true);
    if (entity.status !== status) {
      entity.status = status;
      entity.version += 1;
      entity.updatedAt = new Date();
      await this.accounts.save(entity);
      await this.emitAccount(
        status === 'disabled'
          ? 'service-account.disabled'
          : 'service-account.enabled',
        entity,
      );
    }
    return this.mapper.toResponse(entity);
  }

  /** For the organization's audit log, in the change's transaction. */
  private async emitAccount(
    eventType:
      | 'service-account.created'
      | 'service-account.disabled'
      | 'service-account.enabled',
    entity: ServiceAccountEntity,
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        serviceAccountId: entity.id,
        name: entity.name,
        status: entity.status,
      },
    });
  }

  /** Never the key or its hash: its ID, name and prefix. */
  private async emitApiKey(
    eventType: 'api-key.created' | 'api-key.revoked',
    organizationId: string,
    key: ApiKeyEntity,
    aggregateVersion: 1 | 2,
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: key.id,
      aggregateVersion,
      organizationId,
      payload: {
        apiKeyId: key.id,
        serviceAccountId: key.serviceAccountId,
        name: key.name,
        prefix: key.prefix,
        expiresAt: key.expiresAt?.toISOString() ?? null,
        projectId: key.projectId,
        agentIds: key.agentIds,
      },
    });
  }

  private async load(
    organizationId: string,
    serviceAccountId: string,
    forUpdate = false,
  ): Promise<ServiceAccountEntity> {
    const entity = await this.accounts.findOne({
      where: { id: serviceAccountId, organizationId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(
        `Service account ${serviceAccountId} not found`,
      );
    }
    return entity;
  }
}

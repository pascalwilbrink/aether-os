import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  OnDomainEvent,
  SecretStore,
  TENANT_PURGE,
  type TenantPurge,
} from '@pylon/core';

import { ModelKeyEntity } from './model-key.entity.js';
import { modelKeyPath } from './model-keys.service.js';

/**
 * A deleted organization's model keys in OpenBao (docs/deletion.md), the
 * organization's and its agents', before Krepis's purge deletes their rows.
 */
@Injectable()
export class ModelKeyPurge {
  constructor(
    @InjectRepository(ModelKeyEntity)
    private readonly keys: Repository<ModelKeyEntity>,
    private readonly secrets: SecretStore,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId !== null) return;
    const keys = await this.keys.findBy({
      organizationId: tenant.organizationId,
    });
    for (const key of keys) {
      await this.secrets.delete(
        modelKeyPath(
          key.organizationId,
          key.provider,
          key.scope === 'agent' ? key.scopeId : undefined,
        ),
      );
    }
  }
}

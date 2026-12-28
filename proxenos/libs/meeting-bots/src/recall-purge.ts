import { Injectable } from '@nestjs/common';

import {
  OnDomainEvent,
  SecretStore,
  TENANT_PURGE,
  type TenantPurge,
} from '@proxenos/core';

import { recallSecretPath } from './recall-connections.service.js';

/**
 * A deleted organization's Recall.ai key and webhook secret in OpenBao
 * (`../../docs/deletion.md`); Krepis's purge deletes its rows.
 */
@Injectable()
export class RecallPurge {
  constructor(private readonly secrets: SecretStore) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId !== null) return;
    await this.secrets.delete(recallSecretPath(tenant.organizationId));
  }
}

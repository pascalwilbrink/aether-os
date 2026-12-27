import { Injectable } from '@nestjs/common';

import { OnDomainEvent, TENANT_PURGE, type TenantPurge } from '@episteme/core';

import { KnowledgeStore } from './knowledge.store.js';

/**
 * A deleted project's attachments (docs/deletion.md): queued for
 * `KnowledgeFileSweeper` to delete in Loculus, in the purge's transaction
 * and before Krepis's purge deletes their rows. A deleted organization's
 * files go with Loculus's own purge.
 */
@Injectable()
export class KnowledgePurge {
  constructor(private readonly store: KnowledgeStore) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId !== null) {
      await this.store.queueProjectFiles(tenant.projectId);
    }
  }
}

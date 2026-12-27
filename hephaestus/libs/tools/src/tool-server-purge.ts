import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  OnDomainEvent,
  SecretStore,
  TENANT_PURGE,
  type TenantPurge,
} from '@hephaestus/core';

import { ToolServerEntity } from './tool-server.entity.js';
import { toolServerCredentialPath } from './tool-servers.service.js';

/**
 * A deleted organization's tool server credentials in OpenBao
 * (docs/deletion.md), before Krepis's purge deletes the servers' rows.
 */
@Injectable()
export class ToolServerPurge {
  constructor(
    @InjectRepository(ToolServerEntity)
    private readonly servers: Repository<ToolServerEntity>,
    private readonly secrets: SecretStore,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId !== null) return;
    const servers = await this.servers.find({
      where: { organizationId: tenant.organizationId },
      select: { id: true, organizationId: true },
    });
    for (const server of servers) {
      await this.secrets.delete(
        toolServerCredentialPath(server.organizationId, server.id),
      );
    }
  }
}

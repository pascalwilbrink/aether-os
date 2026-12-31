import { Injectable, Logger } from '@nestjs/common';

import { OnDomainEvent, TENANT_PURGE, type TenantPurge } from '@proxenos/core';
import { GitHubApp } from '@proxenos/github';

import { InstallationsService } from './installations.service.js';

/**
 * A deleted organization's GitHub App installations (`../../docs/deletion.md`):
 * uninstalled on GitHub before Krepis's purge deletes their rows, so the
 * app keeps no access to the organization's repositories. GitHub not
 * answering fails the purge, which is delivered again; no app configured
 * means nothing could have been installed through it.
 */
@Injectable()
export class InstallationPurge {
  private readonly logger = new Logger(InstallationPurge.name);

  constructor(
    private readonly installations: InstallationsService,
    private readonly github: GitHubApp,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId !== null) return;
    const externalIds = await this.installations.externalIdsOf(
      tenant.organizationId,
    );
    if (externalIds.length === 0) return;
    if (!this.github.configured) {
      this.logger.warn(
        `No GitHub App configured: ${externalIds.length} installation(s) of deleted organization ${tenant.organizationId} left on GitHub`,
      );
      return;
    }
    for (const externalId of externalIds) {
      await this.github.uninstall(externalId);
      this.logger.log(
        `Uninstalled GitHub installation ${externalId} of deleted organization ${tenant.organizationId}`,
      );
    }
  }
}

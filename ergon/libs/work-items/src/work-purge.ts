import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { OnDomainEvent, TENANT_PURGE, type TenantPurge } from '@ergon/core';

import { WorkArtifactEntity } from './entities/index.js';

/**
 * A deleted project's artifacts (docs/deletion.md): an artifact is kept
 * once per organization and linked to work, so the ones linked only to the
 * project's work items go with it, before Krepis's purge deletes the
 * links. An artifact also linked to other work stays.
 */
@Injectable()
export class WorkPurge {
  constructor(
    @InjectRepository(WorkArtifactEntity)
    private readonly artifacts: Repository<WorkArtifactEntity>,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    if (tenant.projectId === null) return;
    await this.artifacts.manager.query(
      `DELETE FROM work_artifacts a
        WHERE a.organization_id = $1
          AND EXISTS (
                SELECT 1 FROM work_artifact_links l
                  JOIN work_items i ON i.id = l.work_item_id
                 WHERE l.artifact_id = a.id AND i.project_id = $2)
          AND NOT EXISTS (
                SELECT 1 FROM work_artifact_links l
                  JOIN work_items i ON i.id = l.work_item_id
                 WHERE l.artifact_id = a.id
                   AND i.project_id IS DISTINCT FROM $2)`,
      [tenant.organizationId, tenant.projectId],
    );
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';

import { PolisClient } from './polis-client.js';
import {
  OrganizationSuspendedError,
  ProjectArchivedError,
} from './tenancy.errors.js';

/**
 * Organizations and projects belong to Polis: Loculus asks it, with its own
 * token, before taking an upload (no copy of their state; uploads are far
 * rarer than downloads, which aren't checked: a suspended organization's
 * files stay readable, as Polis's other data does).
 */
@Injectable()
export class TenancyService {
  constructor(private readonly polis: PolisClient) {}

  /**
   * For a project's file: 404 for an organization or project Polis doesn't
   * know, `ORGANIZATION_SUSPENDED` and `PROJECT_ARCHIVED`. For the
   * organization's own (`projectId` null), only the 404.
   */
  async assertAcceptsUploads(
    organizationId: string,
    projectId: string | null,
  ): Promise<void> {
    const organization = await this.polis.getOrganization(organizationId);
    if (!organization) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    // The organization's own files are platform services' (an export's
    // parts, Episteme's attachments), which decide for themselves: an
    // organization suspended can still be exported (docs/export.md).
    if (projectId === null) return;
    if (organization.status === 'suspended') {
      throw new OrganizationSuspendedError(organizationId);
    }
    const project = await this.polis.getProject(organizationId, projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    if (project.status === 'archived') {
      throw new ProjectArchivedError(projectId);
    }
  }
}

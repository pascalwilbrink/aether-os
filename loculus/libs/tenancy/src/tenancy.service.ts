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
   * For a project's file (or, with `projectId` null, the organization's):
   * 404 for an organization or project Polis doesn't know,
   * `ORGANIZATION_SUSPENDED` and `PROJECT_ARCHIVED`.
   */
  async assertAcceptsUploads(
    organizationId: string,
    projectId: string | null,
  ): Promise<void> {
    const organization = await this.polis.getOrganization(organizationId);
    if (!organization) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    if (organization.status === 'suspended') {
      throw new OrganizationSuspendedError(organizationId);
    }
    // The organization's own file.
    if (projectId === null) return;
    const project = await this.polis.getProject(organizationId, projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    if (project.status === 'archived') {
      throw new ProjectArchivedError(projectId);
    }
  }
}

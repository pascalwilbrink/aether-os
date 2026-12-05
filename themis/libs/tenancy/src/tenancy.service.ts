import { Injectable, NotFoundException } from '@nestjs/common';

import { PolisClient } from './polis-client.js';
import {
  OrganizationSuspendedError,
  ProjectArchivedError,
} from './tenancy.errors.js';

/**
 * Organizations and projects belong to Polis: Themis asks it, with its own
 * token, before a write (no copy of their state; policies change rarely).
 * Reads aren't checked: a suspended organization's policies stay readable,
 * and keep applying.
 */
@Injectable()
export class TenancyService {
  constructor(private readonly polis: PolisClient) {}

  /** 404 for an organization Polis doesn't know, `ORGANIZATION_SUSPENDED`. */
  async assertOrganizationAcceptsWrites(organizationId: string): Promise<void> {
    const organization = await this.polis.getOrganization(organizationId);
    if (!organization) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    if (organization.status === 'suspended') {
      throw new OrganizationSuspendedError(organizationId);
    }
  }

  /**
   * The organization's check, then 404 for a project Polis doesn't know in
   * it, `PROJECT_ARCHIVED`.
   */
  async assertProjectAcceptsWrites(
    organizationId: string,
    projectId: string,
  ): Promise<void> {
    await this.assertOrganizationAcceptsWrites(organizationId);
    const project = await this.polis.getProject(organizationId, projectId);
    if (!project || project.organizationId !== organizationId) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    if (project.status === 'archived') {
      throw new ProjectArchivedError(projectId);
    }
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';

import { PolisClient, type PersonState } from './polis-client.js';
import {
  OrganizationSuspendedError,
  ProjectArchivedError,
} from './tenancy.errors.js';

/**
 * Organizations and projects belong to Polis: Synaxis asks it, with its
 * own token, before changing anything (no copy of their state yet;
 * meetings change at people's pace).
 */
@Injectable()
export class TenancyService {
  constructor(private readonly polis: PolisClient) {}

  /** 404 for an unknown organization, `ORGANIZATION_SUSPENDED` for a suspended one. */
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
   * Which of a meeting's owners Polis doesn't have as an active
   * department or team of the organization (for a validation problem).
   */
  async unknownOwners(
    organizationId: string,
    owners: { departmentId: string | null; teamId: string | null },
  ): Promise<('departmentId' | 'teamId')[]> {
    const unknown: ('departmentId' | 'teamId')[] = [];
    if (owners.departmentId) {
      const department = await this.polis.getDepartment(
        organizationId,
        owners.departmentId,
      );
      if (department?.status !== 'active') unknown.push('departmentId');
    }
    if (owners.teamId) {
      const team = await this.polis.getTeam(organizationId, owners.teamId);
      if (team?.status !== 'active') unknown.push('teamId');
    }
    return unknown;
  }

  /** A person of the organization, as Polis has it now, or null. */
  async person(
    organizationId: string,
    personId: string,
  ): Promise<PersonState | null> {
    const person = await this.polis.getPerson(organizationId, personId);
    return person && person.organizationId === organizationId ? person : null;
  }

  /** The organization's checks, then 404 for an unknown project and `PROJECT_ARCHIVED`. */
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

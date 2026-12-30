import { Injectable, Logger, NotFoundException } from '@nestjs/common';

import { ValidationProblemException } from '@episteme/core';

import { PolisClient } from './polis-client.js';
import {
  PolisUnavailableError,
  DepartmentArchivedError,
  OrganizationSuspendedError,
  ProjectArchivedError,
} from './tenancy.errors.js';

export interface ScopeRef {
  type: 'department' | 'team' | 'project';
  id: string;
}

/** What owns a resource: a project, a department, or (neither) the organization. */
export interface Owner {
  projectId: string | null;
  departmentId: string | null;
}

/**
 * Organizations and their departments, teams and projects belong to Polis:
 * Episteme asks it, with its own token, before changing anything (no copy
 * of their state yet).
 */
@Injectable()
export class TenancyService {
  private readonly logger = new Logger(TenancyService.name);
  /** Persons' groups, briefly: every read of a restricted resource asks. */
  private readonly groups = new Map<
    string,
    { at: number; groups: { departmentIds: string[]; teamIds: string[] } }
  >();

  constructor(private readonly polis: PolisClient) {}

  /**
   * The departments and active teams these persons are in, for matching a
   * restricted resource's access list (kept a minute). Without Polis, none:
   * restricted resources stay closed to whoever only a group opens them to.
   */
  async groupsOf(
    organizationId: string,
    personIds: Iterable<string>,
  ): Promise<{ departmentIds: Set<string>; teamIds: Set<string> }> {
    const departmentIds = new Set<string>();
    const teamIds = new Set<string>();
    const now = Date.now();
    for (const personId of personIds) {
      const key = `${organizationId}:${personId}`;
      let cached = this.groups.get(key);
      if (!cached || now - cached.at > GROUPS_TTL_MS) {
        try {
          const found = await this.polis.getPersonGroups(
            organizationId,
            personId,
          );
          cached = {
            at: now,
            groups: found ?? { departmentIds: [], teamIds: [] },
          };
          if (this.groups.size >= GROUPS_CACHE_SIZE) this.groups.clear();
          this.groups.set(key, cached);
        } catch (error) {
          if (!(error instanceof PolisUnavailableError)) throw error;
          this.logger.warn(
            `Couldn't ask Polis for a person's groups: ${error.message}`,
          );
          continue;
        }
      }
      cached.groups.departmentIds.forEach((id) => departmentIds.add(id));
      cached.groups.teamIds.forEach((id) => teamIds.add(id));
    }
    return { departmentIds, teamIds };
  }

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
   * The organization's checks, then the owning project or department: an
   * unknown one is a `400` naming the field, an archived one
   * `PROJECT_ARCHIVED` / `DEPARTMENT_ARCHIVED`.
   */
  async assertOwnerAcceptsWrites(
    organizationId: string,
    owner: Owner,
  ): Promise<void> {
    await this.assertOrganizationAcceptsWrites(organizationId);
    if (owner.projectId) {
      const project = await this.polis.getProject(
        organizationId,
        owner.projectId,
      );
      if (project?.organizationId !== organizationId)
        throw unknownOwner('projectId');
      if (project.status === 'archived')
        throw new ProjectArchivedError(owner.projectId);
    }
    if (owner.departmentId) {
      const department = await this.polis.getDepartment(
        organizationId,
        owner.departmentId,
      );
      if (department?.organizationId !== organizationId)
        throw unknownOwner('departmentId');
      if (department.status === 'archived') {
        throw new DepartmentArchivedError(owner.departmentId);
      }
    }
  }

  /**
   * The indexes of the scopes Polis doesn't have as an active department,
   * team or project of the organization (for a validation problem).
   */
  async unknownScopes(
    organizationId: string,
    scopes: readonly ScopeRef[],
  ): Promise<number[]> {
    const unknown: number[] = [];
    for (const [index, scope] of scopes.entries()) {
      const state =
        scope.type === 'department'
          ? await this.polis.getDepartment(organizationId, scope.id)
          : scope.type === 'team'
            ? await this.polis.getTeam(organizationId, scope.id)
            : await this.polis.getProject(organizationId, scope.id);
      if (
        state?.organizationId !== organizationId ||
        state.status !== 'active'
      ) {
        unknown.push(index);
      }
    }
    return unknown;
  }
}

const GROUPS_TTL_MS = 60_000;
const GROUPS_CACHE_SIZE = 10_000;

function unknownOwner(
  field: 'projectId' | 'departmentId',
): ValidationProblemException {
  return new ValidationProblemException([
    {
      pointer: `/${field}`,
      parameter: null,
      code: 'INVALID',
      detail: `Not a ${field === 'projectId' ? 'project' : 'department'} of the organization.`,
    },
  ]);
}

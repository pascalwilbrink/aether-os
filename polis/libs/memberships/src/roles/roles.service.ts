import { Injectable } from '@nestjs/common';

import {
  ORGANIZATION_PERMISSION_ROLES,
  ORGANIZATION_ROLE_DESCRIPTIONS,
  ORGANIZATION_ROLES,
  PEOPLE_ONLY_ORGANIZATION_PERMISSIONS,
  PEOPLE_ONLY_PROJECT_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  PROJECT_PERMISSION_ROLES,
  PROJECT_ROLE_DESCRIPTIONS,
  PROJECT_ROLES,
  projectRoleCap,
  SESSION_ORGANIZATION_PERMISSIONS,
  SESSION_PROJECT_PERMISSIONS,
  type ApiTypes,
  type OrganizationPermission,
  type ProjectPermission,
} from '@polis/core';

/**
 * Krepis's role → permission table, read out (`GET /v1/roles`): the same
 * for every organization, never stored or changed here.
 */
@Injectable()
export class RolesService {
  roles(): ApiTypes.RolesResponse {
    const organization = Object.entries(ORGANIZATION_PERMISSION_ROLES) as [
      OrganizationPermission,
      readonly string[],
    ][];
    const project = Object.entries(PROJECT_PERMISSION_ROLES) as [
      ProjectPermission,
      readonly string[],
    ][];
    return {
      organizationRoles: ORGANIZATION_ROLES.map((role) => ({
        role,
        description: ORGANIZATION_ROLE_DESCRIPTIONS[role],
      })),
      projectRoles: PROJECT_ROLES.map((role) => ({
        role,
        description: PROJECT_ROLE_DESCRIPTIONS[role],
      })),
      projectRoleCaps: ORGANIZATION_ROLES.map((role) => ({
        organizationRole: role,
        // Every organization role allows at least `viewer`.
        highestProjectRole: projectRoleCap([role]) ?? 'viewer',
      })),
      permissions: [
        ...organization.map(([name, roles]) => ({
          name,
          scope: 'organization' as const,
          description: PERMISSION_DESCRIPTIONS[name],
          roles: [...roles],
          peopleOnly: PEOPLE_ONLY_ORGANIZATION_PERMISSIONS.includes(name),
          inSessions: SESSION_ORGANIZATION_PERMISSIONS.includes(name),
        })),
        ...project.map(([name, roles]) => ({
          name,
          scope: 'project' as const,
          description: PERMISSION_DESCRIPTIONS[name],
          roles: [...roles],
          peopleOnly: PEOPLE_ONLY_PROJECT_PERMISSIONS.includes(name),
          // A session's model calls rest on the person's `session:use`.
          inSessions:
            SESSION_PROJECT_PERMISSIONS.includes(name) ||
            name === 'model:invoke',
        })),
      ],
    };
  }
}

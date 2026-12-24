import { RolesService } from './roles.service.js';

describe('RolesService', () => {
  const roles = new RolesService().roles();
  const permission = (name: string, scope: 'organization' | 'project') =>
    roles.permissions.find((p) => p.name === name && p.scope === scope);

  it('reads out every role with a description', () => {
    expect(roles.organizationRoles.map((r) => r.role)).toEqual([
      'owner',
      'admin',
      'member',
      'viewer',
    ]);
    expect(roles.projectRoles.map((r) => r.role)).toEqual([
      'admin',
      'approver',
      'editor',
      'viewer',
    ]);
    for (const role of [...roles.organizationRoles, ...roles.projectRoles]) {
      expect(role.description).not.toBe('');
    }
  });

  it('gives each organization role its highest project role', () => {
    expect(roles.projectRoleCaps).toEqual([
      { organizationRole: 'owner', highestProjectRole: 'admin' },
      { organizationRole: 'admin', highestProjectRole: 'admin' },
      { organizationRole: 'member', highestProjectRole: 'approver' },
      { organizationRole: 'viewer', highestProjectRole: 'viewer' },
    ]);
  });

  it('describes every permission with its roles and limits', () => {
    expect(permission('org:audit:read', 'organization')).toMatchObject({
      roles: ['owner', 'admin'],
      peopleOnly: false,
      inSessions: false,
    });
    expect(permission('task:approve', 'project')).toMatchObject({
      roles: ['admin', 'approver'],
      peopleOnly: true,
    });
    expect(permission('model:invoke', 'project')).toMatchObject({
      inSessions: true,
    });
    expect(permission('knowledge:read', 'project')?.inSessions).toBe(true);
    for (const p of roles.permissions) {
      expect(p.description).not.toBe('');
      expect(p.roles.length).toBeGreaterThan(0);
    }
  });
});

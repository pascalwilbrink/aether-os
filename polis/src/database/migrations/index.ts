import { Initial1794741066659 } from './1794741066659-Initial.js';
import { Memberships1794743007032 } from './1794743007032-Memberships.js';
import { Outbox1794744119144 } from './1794744119144-Outbox.js';
import { MembershipsBySubjectType1795000000000 } from './1795000000000-MembershipsBySubjectType.js';
import { ProjectMemberships1794766125332 } from './1794766125332-ProjectMemberships.js';
import { Departments1795550000000 } from './1795550000000-Departments.js';
import { UsersAndInbox1795560000000 } from './1795560000000-UsersAndInbox.js';
import { Persons1795570000000 } from './1795570000000-Persons.js';
import { Teams1795590000000 } from './1795590000000-Teams.js';
import { UserVersions1795610000000 } from './1795610000000-UserVersions.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { Invitations1797583432641 } from './1797583432641-Invitations.js';
import { AgentPlacements1797600000000 } from './1797600000000-AgentPlacements.js';
import { OrganizationDeletion1799900000000 } from './1799900000000-OrganizationDeletion.js';
import { UserTombstones1800000000000 } from './1800000000000-UserTombstones.js';
import { OrganizationExports1800100000000 } from './1800100000000-OrganizationExports.js';
import { OrganizationExportPartFiles1800200000000 } from './1800200000000-OrganizationExportPartFiles.js';

/**
 * Every migration, oldest first. Generate one with
 * `pnpm build && pnpm migration:generate src/database/migrations/<Name>`,
 * review it, and add it here. Migrations must stay compatible with the
 * previous release (expand, then contract): there are no down migrations.
 */
export const migrations = [
  Initial1794741066659,
  Memberships1794743007032,
  Outbox1794744119144,
  ProjectMemberships1794766125332,
  MembershipsBySubjectType1795000000000,
  Departments1795550000000,
  UsersAndInbox1795560000000,
  Persons1795570000000,
  Teams1795590000000,
  UserVersions1795610000000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  Invitations1797583432641,
  AgentPlacements1797600000000,
  OrganizationDeletion1799900000000,
  UserTombstones1800000000000,
  OrganizationExports1800100000000,
  OrganizationExportPartFiles1800200000000,
];

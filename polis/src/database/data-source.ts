import 'reflect-metadata';

import { DataSource } from 'typeorm';

import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
  postgresOptions,
} from '@aether-os/krepis';

import { OrganizationEntity } from '../../libs/organizations/src/organization.entity.js';
import { MembershipEntity } from '../../libs/memberships/src/membership.entity.js';
import { ProjectEntity } from '../../libs/projects/src/project.entity.js';
import { ProjectMembershipEntity } from '../../libs/project-memberships/src/project-membership.entity.js';
import { DepartmentEntity } from '../../libs/departments/src/department.entity.js';
import { UserEntity } from '../../libs/users/src/user.entity.js';
import { PersonEntity } from '../../libs/persons/src/person.entity.js';
import { PersonDepartmentEntity } from '../../libs/persons/src/person-department.entity.js';
import { PersonInvitationEntity } from '../../libs/persons/src/person-invitation.entity.js';
import { TeamEntity } from '../../libs/teams/src/team.entity.js';
import { TeamDepartmentEntity } from '../../libs/teams/src/team-department.entity.js';
import { TeamMemberEntity } from '../../libs/teams/src/team-member.entity.js';
import { AgentPlacementEntity } from '../../libs/agent-placements/src/agent-placement.entity.js';
import { OrganizationExportEntity } from '../../libs/organizations/src/exports/organization-export.entity.js';
import { OrganizationExportPartEntity } from '../../libs/organizations/src/exports/organization-export-part.entity.js';
import { OrganizationExportFileDeletionEntity } from '../../libs/organizations/src/exports/organization-export-file-deletion.entity.js';
import { migrations } from './migrations/index.js';

/**
 * The data source the TypeORM CLI uses (`pnpm migration:run`,
 * `pnpm migration:generate`), on the compiled output in dist/. Entities are
 * listed here because the CLI doesn't run Nest's `autoLoadEntities`.
 */
try {
  process.loadEnvFile();
} catch {
  // No .env file: the environment is used as is.
}

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set (see .env.example)');
}

export default new DataSource(
  postgresOptions({
    url,
    migrations,
    entities: [
      OrganizationEntity,
      ProjectEntity,
      MembershipEntity,
      OutboxMessageEntity,
      AccessChangeEntity,
      RateLimitWindowEntity,
      ProjectMembershipEntity,
      DepartmentEntity,
      UserEntity,
      PersonEntity,
      PersonDepartmentEntity,
      PersonInvitationEntity,
      TeamEntity,
      TeamDepartmentEntity,
      TeamMemberEntity,
      AgentPlacementEntity,
      OrganizationExportEntity,
      OrganizationExportPartEntity,
      OrganizationExportFileDeletionEntity,
      InboxMessageEntity,
    ],
  }),
);

import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(
  app: INestApplicationContext,
): Promise<void> {
  await app
    .get(DataSource)
    .query(
      'TRUNCATE organizations, departments, projects, memberships, project_memberships, users, persons, person_departments, person_invitations, teams, team_departments, team_members, agent_placements, organization_exports, organization_export_parts, organization_export_file_deletions, outbox, inbox, access_changes, rate_limit_windows',
    );
}

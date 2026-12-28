import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { AccessControl, ValidationProblemException } from '@synaxis/core';
import { TenancyService } from '@synaxis/tenancy';

type Scope = { organizationId: string; projectId: string | null };

/**
 * Who may see and change meetings (docs/synaxis.md, Permissions):
 * `meeting:read` / `meeting:manage` in their project, or
 * `org:meeting:read` / `org:meeting:write` for the organization's own
 * meetings, which a token limited to one project never reaches.
 */
@Injectable()
export class MeetingAccess {
  constructor(
    private readonly access: AccessControl,
    private readonly tenancy: TenancyService,
  ) {}

  /** The caller's `sub`. */
  subject(): string {
    return this.access.principal().sub;
  }

  /** Whether the caller is a person with their own token (not a service's). */
  isPerson(): boolean {
    const principal = this.access.principal();
    return principal.subType === 'user' && !principal.sessionId;
  }

  /** 404 for a project the caller can't see, 403 without the permission. */
  assertCan(projectId: string | null, kind: 'read' | 'write'): void {
    if (projectId) {
      this.access.assertProjectPermission(
        projectId,
        kind === 'read' ? 'meeting:read' : 'meeting:manage',
      );
      return;
    }
    const permission =
      kind === 'read' ? 'org:meeting:read' : 'org:meeting:write';
    if (
      this.access.principal().projectId !== null ||
      !this.access.hasOrganizationPermission(permission)
    ) {
      throw new ForbiddenException(`Missing permission ${permission}`);
    }
  }

  /** `assertCan`, with the meeting's own 404 when its project is hidden. */
  assertCanOnMeeting(
    meeting: { id: string; projectId: string | null },
    kind: 'read' | 'write',
  ): void {
    try {
      this.assertCan(meeting.projectId, kind);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException(`Meeting ${meeting.id} not found`);
      }
      throw error;
    }
  }

  /** The organization (and project) accept writes, as Polis has them now. */
  async assertAcceptsWrites({ organizationId, projectId }: Scope) {
    if (projectId) {
      await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    } else {
      await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    }
  }

  /** A meeting's department and team are active ones of the organization; 400 otherwise. */
  async assertOwners(
    organizationId: string,
    owners: { departmentId: string | null; teamId: string | null },
  ): Promise<void> {
    const unknown = await this.tenancy.unknownOwners(organizationId, owners);
    if (unknown.length > 0) {
      throw new ValidationProblemException(
        unknown.map((field) => ({
          pointer: `/${field}`,
          parameter: null,
          code: 'UNKNOWN',
          detail: `Not an active ${field === 'departmentId' ? 'department' : 'team'} of the organization.`,
        })),
      );
    }
  }

  /** A person of the organization (Polis), or null. */
  person(organizationId: string, personId: string) {
    return this.tenancy.person(organizationId, personId);
  }
}

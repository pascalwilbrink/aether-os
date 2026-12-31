import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';

import {
  AccessControl,
  ifMatches,
  type OrganizationPermission,
  type ProjectPermission,
} from '@episteme/core';
import { PersonDirectory } from '@episteme/persons';
import { TenancyService, type Owner } from '@episteme/tenancy';

import {
  callerKeys,
  isOpenTo,
  personsIn,
  type StewardRole,
} from './domain/index.js';
import type {
  Actor,
  KnowledgeResourceEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import { resourceArchived } from './knowledge.errors.js';

/** What lists may show the caller (`KnowledgeStore`'s filters). */
export interface Readable {
  /** The projects whose resources the caller may read. */
  projects: 'all' | string[];
  /** Whether the caller reads the organization's and departments' resources. */
  organization: boolean;
  /** The keys restricted resources must be open to (`audience`), or `all` for whoever sees them all. */
  audience: 'all' | string[];
  /** Projects whose restricted resources the caller sees all of (they may govern them). */
  governedProjects: string[];
}

/** What a caller does with a resource; the permission follows its owner. */
export type KnowledgeAction =
  'read' | 'draft' | 'review' | 'publish' | 'govern';

const ORGANIZATION: Record<KnowledgeAction, OrganizationPermission> = {
  read: 'org:knowledge:read',
  draft: 'org:knowledge:draft',
  review: 'org:knowledge:review',
  publish: 'org:knowledge:publish',
  govern: 'org:knowledge:govern',
};

/** A project's resource takes the project's knowledge permissions, as Seshat's items do. */
const PROJECT: Record<KnowledgeAction, ProjectPermission> = {
  read: 'knowledge:read',
  draft: 'knowledge:propose',
  review: 'knowledge:approve',
  publish: 'knowledge:approve',
  govern: 'project:manage',
};

/**
 * Who may do what with a resource (episteme/CLAUDE.md, Security): the
 * permission for the action follows the resource's owner (the organization
 * and departments: `org:knowledge:*`; a project: its `knowledge:*`), and
 * stewardship decides where the contract says "as one of its owners".
 * Stewards are Polis persons; the caller is one when Polis links them to
 * the caller's user. A restricted resource is, besides, a 404 to anyone it
 * isn't open to (its stewards, its access list, whoever may govern it).
 */
@Injectable()
export class KnowledgeAccess {
  constructor(
    private readonly access: AccessControl,
    private readonly persons: PersonDirectory,
    private readonly tenancy: TenancyService,
  ) {}

  /** The caller, as resources record it. */
  actor(): Actor {
    const principal = this.access.principal();
    return {
      sub: principal.sub,
      subType: principal.subType,
      agentId: principal.agentId,
      agentVersionId: principal.agentVersionId,
      taskId: principal.taskId,
    };
  }

  /** Whether the caller may take the action on what this owner owns. */
  can(owner: Owner, action: KnowledgeAction): boolean {
    if (action === 'read' && this.isPlatformReader()) return true;
    if (owner.projectId) {
      try {
        this.access.assertProjectPermission(owner.projectId, PROJECT[action]);
        return true;
      } catch {
        return false;
      }
    }
    return this.access.hasOrganizationPermission(ORGANIZATION[action]);
  }

  /**
   * 403 without the permission; a project's resource whose project the
   * caller can't read is a 404, as if it didn't exist.
   */
  assertCan(owner: Owner, action: KnowledgeAction): void {
    if (action === 'read' && this.isPlatformReader()) return;
    if (owner.projectId) {
      this.access.assertProjectPermission(owner.projectId, PROJECT[action]);
      return;
    }
    const permission = ORGANIZATION[action];
    if (!this.access.hasOrganizationPermission(permission)) {
      throw new ForbiddenException(`Missing permission ${permission}`);
    }
  }

  /** The projects whose resources the caller may read: `all`, or their IDs. */
  readableProjects(): 'all' | string[] {
    return this.access.readableProjects();
  }

  /** What lists may show the caller, restricted resources included. */
  async readable(organizationId: string): Promise<Readable> {
    const principal = this.access.principal();
    const all =
      this.isPlatformReader() ||
      this.access.hasOrganizationPermission('org:knowledge:govern');
    return {
      projects: this.readableProjects(),
      organization: this.readsOrganization(),
      audience: all ? 'all' : await this.keys(organizationId),
      governedProjects: all
        ? []
        : Object.keys(principal.projectRoles).filter((projectId) =>
            this.can({ projectId, departmentId: null }, 'govern'),
          ),
    };
  }

  /**
   * Whether a restricted resource is open to the caller: those who may
   * govern it, platform readers, and its audience (its stewards and access
   * list). Unrestricted ones are.
   */
  async isOpen(resource: KnowledgeResourceEntity): Promise<boolean> {
    if (!resource.restricted) return true;
    if (this.isPlatformReader() || this.can(resource, 'govern')) return true;
    return isOpenTo(
      true,
      resource.audience,
      await this.keys(resource.organizationId),
    );
  }

  /**
   * 404 unless the resource is open to the caller, then `assertCan`: what
   * every call on a resource checks first.
   */
  async assertOn(
    resource: KnowledgeResourceEntity,
    action: KnowledgeAction,
  ): Promise<void> {
    this.assertCan(resource, 'read');
    if (!(await this.isOpen(resource))) {
      throw new NotFoundException(`Resource ${resource.id} not found`);
    }
    if (action !== 'read') this.assertCan(resource, action);
  }

  /** The resources the caller may read, in order. */
  async filterReadable<T extends KnowledgeResourceEntity>(
    resources: readonly T[],
  ): Promise<T[]> {
    const readable: T[] = [];
    for (const resource of resources) {
      if (this.can(resource, 'read') && (await this.isOpen(resource))) {
        readable.push(resource);
      }
    }
    return readable;
  }

  /** The keys the caller matches in audiences: its subject, its persons and their teams and departments. */
  private async keys(organizationId: string): Promise<string[]> {
    const principal = this.access.principal();
    const persons = await this.callerPersons(organizationId);
    const groups =
      persons.size > 0
        ? await this.tenancy.groupsOf(organizationId, persons)
        : { departmentIds: [], teamIds: [] };
    return callerKeys({
      sub: principal.sub,
      persons,
      teams: groups.teamIds,
      departments: groups.departmentIds,
    });
  }

  /** Whether the caller may read the organization's and departments' resources. */
  readsOrganization(): boolean {
    return (
      this.isPlatformReader() ||
      this.access.hasOrganizationPermission('org:knowledge:read')
    );
  }

  /** The persons of Polis the caller is (none for services and agents). */
  async callerPersons(organizationId: string): Promise<Set<string>> {
    const principal = this.access.principal();
    if (principal.subType !== 'user') return new Set();
    return new Set(
      await this.persons.personsOfUser(organizationId, principal.sub),
    );
  }

  /** Whether the caller is one of the resource's stewards in these roles. */
  async isSteward(
    resource: KnowledgeResourceEntity,
    roles: readonly StewardRole[],
  ): Promise<boolean> {
    const holders = personsIn(resource.stewards, roles);
    if (holders.size === 0) return false;
    for (const person of await this.callerPersons(resource.organizationId)) {
      if (holders.has(person)) return true;
    }
    return false;
  }

  /**
   * 403 unless the caller may take the action, or drafts and is one of the
   * resource's owners (404 for a project the caller can't read).
   */
  async assertOwnerOr(
    resource: KnowledgeResourceEntity,
    action: KnowledgeAction,
  ): Promise<void> {
    await this.assertOn(resource, 'read');
    if (this.can(resource, action)) return;
    if (
      this.can(resource, 'draft') &&
      (await this.isSteward(resource, ['owner']))
    ) {
      return;
    }
    throw new ForbiddenException(
      `Only the resource's owners or those who may ${action} it may do this`,
    );
  }

  /**
   * 403 unless the caller drafts and wrote the version (or submitted it:
   * `author`), or is an owner or maintainer of the resource.
   */
  async assertCanEdit(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
    author: Actor = version.authoredBy,
  ): Promise<void> {
    await this.assertOn(resource, 'draft');
    if (author.sub === this.access.principal().sub) return;
    if (await this.isSteward(resource, ['owner', 'maintainer'])) return;
    throw new ForbiddenException(
      "Only its author and the resource's owners and maintainers may do this",
    );
  }

  /**
   * Before a change: the owner accepts writes (Polis), the resource isn't
   * archived, and `If-Match` (if any) is its version.
   */
  async assertWritable(
    resource: KnowledgeResourceEntity,
    ifMatch?: string,
  ): Promise<void> {
    if (ifMatch !== undefined)
      assertMatches(ifMatch, resource.version, 'Resource');
    if (resource.status === 'archived') throw resourceArchived();
    await this.tenancy.assertOwnerAcceptsWrites(
      resource.organizationId,
      resource,
    );
  }

  async assertOwnerWritable(
    organizationId: string,
    owner: Owner,
  ): Promise<void> {
    await this.tenancy.assertOwnerAcceptsWrites(organizationId, owner);
  }

  private isPlatformReader(): boolean {
    const principal = this.access.principal();
    return (
      principal.subType === 'service' &&
      this.access.hasPlatformPermission('platform:read')
    );
  }
}

/** 412 unless `If-Match` names this version (Krepis's `ifMatches`: `"3"`, `3`, `W/"3"`, `*` or a list). */
export function assertMatches(
  ifMatch: string,
  current: number,
  what: string,
): void {
  if (!ifMatches(ifMatch, current)) {
    throw new PreconditionFailedException(`${what} is at ${current}`);
  }
}

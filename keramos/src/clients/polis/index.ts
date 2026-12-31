import { answer } from '../problem.js';
import { createClient } from './generated/client/index.js';
import {
  archiveProject,
  createOrganization,
  createProject,
  getOrganization,
  getProject,
  listMembershipsOfSubject,
  listProjects,
} from './generated/sdk.gen.js';
import type {
  OrganizationResponse,
  ProjectResponse,
  SubjectMembershipResponse,
  SubjectType,
} from './generated/types.gen.js';

/**
 * Polis's HTTP API, generated from ../contracts/polis.openapi.yaml
 * (`pnpm generate:api`, never edited by hand). Commands use the `Polis`
 * interface; each call takes the token it's made with, since a token is
 * for one organization.
 */
export type Organization = OrganizationResponse;
export type Membership = SubjectMembershipResponse;
export type Project = ProjectResponse;

export interface Polis {
  /** Every organization membership of a principal (Polis lists the caller's own). */
  memberships(
    token: string,
    subjectType: SubjectType,
    subject: string,
  ): Promise<Membership[]>;
  /** An organization, with a token for it. */
  organization(token: string, organizationId: string): Promise<Organization>;
  /** The organization's projects the caller can read, every cursor followed. */
  projects(token: string, organizationId: string): Promise<Project[]>;
  /** One project, with `project:read` in it. */
  project(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<Project>;
  /** A new project; its creator gets a role in it (Polis decides which). */
  createProject(
    token: string,
    organizationId: string,
    request: { name: string; slug: string; description: string },
  ): Promise<Project>;
  /** Archives a project, as of the version read (`If-Match`). */
  archiveProject(
    token: string,
    organizationId: string,
    projectId: string,
    version: number,
  ): Promise<Project>;
  /** A new organization, whose owner the caller becomes. */
  createOrganization(
    token: string,
    request: { name: string; slug: string },
  ): Promise<Organization>;
}

export class HttpPolis implements Polis {
  constructor(private readonly url: string) {}

  private client(token: string) {
    return createClient({ baseUrl: this.url, auth: token });
  }

  async memberships(
    token: string,
    subjectType: SubjectType,
    subject: string,
  ): Promise<Membership[]> {
    const client = this.client(token);
    const items: Membership[] = [];
    let cursor: string | undefined;
    do {
      const page = await answer('Polis', this.url, () =>
        listMembershipsOfSubject({
          client,
          query: { subjectType, subject, limit: 100, cursor },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }

  organization(token: string, organizationId: string): Promise<Organization> {
    return answer('Polis', this.url, () =>
      getOrganization({
        client: this.client(token),
        path: { organizationId },
      }),
    );
  }

  async projects(token: string, organizationId: string): Promise<Project[]> {
    const client = this.client(token);
    const items: Project[] = [];
    let cursor: string | undefined;
    do {
      const page = await answer('Polis', this.url, () =>
        listProjects({
          client,
          path: { organizationId },
          query: { limit: 100, cursor },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }

  project(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<Project> {
    return answer('Polis', this.url, () =>
      getProject({
        client: this.client(token),
        path: { organizationId, projectId },
      }),
    );
  }

  createProject(
    token: string,
    organizationId: string,
    request: { name: string; slug: string; description: string },
  ): Promise<Project> {
    return answer('Polis', this.url, () =>
      createProject({
        client: this.client(token),
        path: { organizationId },
        body: request,
      }),
    );
  }

  archiveProject(
    token: string,
    organizationId: string,
    projectId: string,
    version: number,
  ): Promise<Project> {
    return answer('Polis', this.url, () =>
      archiveProject({
        client: this.client(token),
        path: { organizationId, projectId },
        headers: { 'If-Match': `"${version}"` },
      }),
    );
  }

  createOrganization(
    token: string,
    request: { name: string; slug: string },
  ): Promise<Organization> {
    return answer('Polis', this.url, () =>
      createOrganization({ client: this.client(token), body: request }),
    );
  }
}

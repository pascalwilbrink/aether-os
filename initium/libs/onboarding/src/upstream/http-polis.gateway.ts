import { Inject, Injectable, Logger } from '@nestjs/common';

import { createPolisHttpClient, PolisApi } from '@initium/core';

import {
  PolisGateway,
  type Created,
  type CreatedPerson,
  type PersonInvitation,
  type GroupKind,
} from './polis-gateway.js';
import { upstreamCall, type UpstreamResult } from './upstream-call.js';

export const UPSTREAM_OPTIONS = Symbol('UPSTREAM_OPTIONS');

export interface UpstreamOptions {
  polisUrl: string;
  pylonUrl: string;
  kairosUrl: string;
  /** Plan applications' owners (libs/applications); without one, its steps are `503`. */
  archeionUrl?: string;
  agoraUrl?: string;
  hephaestusUrl?: string;
  proxenosUrl?: string;
  ergonUrl?: string;
  themisUrl?: string;
  epistemeUrl?: string;
  pistisUrl?: string;
  /** Per call; docs/engineering.md's default is 5 seconds. */
  timeoutMs: number;
}

/** How many pages of 100 a lookup reads: an organization being set up is small. */
const MAX_PAGES = 20;

/** `PolisGateway` over Polis's HTTP API, with the client generated from its spec. */
@Injectable()
export class HttpPolisGateway extends PolisGateway {
  private readonly logger = new Logger(HttpPolisGateway.name);
  private readonly client: ReturnType<typeof createPolisHttpClient>;

  constructor(@Inject(UPSTREAM_OPTIONS) options: UpstreamOptions) {
    super();
    this.client = createPolisHttpClient({
      baseUrl: options.polisUrl,
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.timeout(options.timeoutMs),
        }),
    });
  }

  async createOrganization(
    token: string,
    body: { name: string; slug: string },
  ): Promise<Created> {
    const created = await this.call(() =>
      PolisApi.createOrganization({ ...this.as(token), body }),
    );
    return { id: created.id, createdBy: created.createdBy };
  }

  async ownedOrganizationBySlug(
    token: string,
    sub: string,
    slug: string,
  ): Promise<string | null> {
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await this.call(() =>
        PolisApi.listMembershipsOfSubject({
          ...this.as(token),
          query: { subjectType: 'user', subject: sub, limit: 100, cursor },
        }),
      );
      const owned = result.items.find(
        (m) => m.organization.slug === slug && m.roles.includes('owner'),
      );
      if (owned) return owned.organizationId;
      if (!result.nextCursor) return null;
      cursor = result.nextCursor;
    }
    return null;
  }

  async createDepartment(
    token: string,
    organizationId: string,
    body: { name: string; slug: string; description: string },
  ): Promise<Created> {
    const created = await this.call(() =>
      PolisApi.createDepartment({
        ...this.as(token),
        path: { organizationId },
        body,
      }),
    );
    return { id: created.id, createdBy: created.createdBy };
  }

  async createTeam(
    token: string,
    organizationId: string,
    body: {
      name: string;
      slug: string;
      description: string;
      departmentIds: string[];
    },
  ): Promise<Created> {
    const created = await this.call(() =>
      PolisApi.createTeam({
        ...this.as(token),
        path: { organizationId },
        body,
      }),
    );
    return { id: created.id, createdBy: created.createdBy };
  }

  async createProject(
    token: string,
    organizationId: string,
    body: {
      name: string;
      slug: string;
      description: string;
      departmentId: string | null;
    },
  ): Promise<Created> {
    const created = await this.call(() =>
      PolisApi.createProject({
        ...this.as(token),
        path: { organizationId },
        body,
      }),
    );
    return { id: created.id, createdBy: created.createdBy };
  }

  async findBySlug(
    token: string,
    organizationId: string,
    kind: GroupKind,
    slug: string,
  ): Promise<Created | null> {
    const list = {
      department: PolisApi.listDepartments,
      team: PolisApi.listTeams,
      project: PolisApi.listProjects,
    }[kind] as (options: {
      client: ReturnType<typeof createPolisHttpClient>;
      auth: () => string;
      path: { organizationId: string };
      query: { limit: number; cursor?: string };
    }) => Promise<
      UpstreamResult<{
        items: { id: string; slug: string; createdBy: string }[];
        nextCursor: string | null;
      }>
    >;
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await this.call(() =>
        list({
          ...this.as(token),
          path: { organizationId },
          query: { limit: 100, cursor },
        }),
      );
      const found = result.items.find((item) => item.slug === slug);
      if (found) return { id: found.id, createdBy: found.createdBy };
      if (!result.nextCursor) return null;
      cursor = result.nextCursor;
    }
    return null;
  }

  async createPerson(
    token: string,
    organizationId: string,
    body: { name: string; email: string; departmentIds: string[] },
  ): Promise<CreatedPerson> {
    const created = await this.call(() =>
      PolisApi.createPerson({
        ...this.as(token),
        path: { organizationId },
        body,
      }),
    );
    return { id: created.id, userId: created.userId };
  }

  async findPersonByEmail(
    token: string,
    organizationId: string,
    email: string,
  ): Promise<CreatedPerson | null> {
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await this.call(() =>
        PolisApi.listPersons({
          ...this.as(token),
          path: { organizationId },
          query: { limit: 100, cursor },
        }),
      );
      const found = result.items.find((p) => p.email === email);
      if (found) return { id: found.id, userId: found.userId };
      if (!result.nextCursor) return null;
      cursor = result.nextCursor;
    }
    return null;
  }

  async invitePerson(
    token: string,
    organizationId: string,
    personId: string,
    body: { role: string },
  ): Promise<PersonInvitation> {
    const invitation = await this.call(() =>
      PolisApi.invitePerson({
        ...this.as(token),
        path: { organizationId, personId },
        body: { role: body.role as PolisApi.InvitationRole },
      }),
    );
    return invitationOf(invitation);
  }

  async personInvitation(
    token: string,
    organizationId: string,
    personId: string,
  ): Promise<PersonInvitation> {
    const invitation = await this.call(() =>
      PolisApi.getPersonInvitation({
        ...this.as(token),
        path: { organizationId, personId },
      }),
    );
    return invitationOf(invitation);
  }

  /** The person's token, passed on as it came. */
  private as(token: string) {
    return { client: this.client, auth: () => token };
  }

  private call<T>(request: () => Promise<UpstreamResult<T>>): Promise<T> {
    return upstreamCall('Polis', request, this.logger);
  }
}

function invitationOf(
  invitation: PolisApi.InvitationResponse,
): PersonInvitation {
  return {
    id: invitation.id,
    status: invitation.status,
    membershipId: invitation.membershipId,
  };
}

import { ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { ProblemException } from '@initium/core';
import type {
  Created,
  CreatedPerson,
  GroupKind,
  PolisGateway,
} from '@initium/onboarding';

interface Group {
  id: string;
  organizationId: string;
  slug: string;
  createdBy: string;
  name: string;
  departmentIds: string[];
  departmentId: string | null;
}

/**
 * Polis as Initium sees it: slugs and email addresses unique per
 * organization, persons linked to the users in `signedUp` by email address.
 * `fail(method)` makes the next call fail (`lost`: it's done, but the
 * answer is lost).
 */
export class FakePolis implements PolisGateway {
  readonly organizations: (Group & { owner: string })[] = [];
  readonly groups: (Group & { kind: GroupKind })[] = [];
  readonly persons: (CreatedPerson & {
    organizationId: string;
    email: string;
    departmentIds: string[];
  })[] = [];
  readonly memberships: {
    id: string;
    organizationId: string;
    subject: string;
    roles: string[];
  }[] = [];
  /** Signed-up Pistis users, by email address. */
  readonly signedUp = new Map<string, string>();
  /** The tokens each call came with. */
  readonly tokens: string[] = [];
  private readonly failures = new Map<string, 'unavailable' | 'lost'>();

  fail(
    method: keyof PolisGateway,
    how: 'unavailable' | 'lost' = 'unavailable',
  ) {
    this.failures.set(method, how);
  }

  createOrganization(
    token: string,
    body: { name: string; slug: string },
  ): Promise<Created> {
    return this.run('createOrganization', token, () => {
      if (this.organizations.some((o) => o.slug === body.slug)) {
        throw conflict('ORGANIZATION_SLUG_TAKEN');
      }
      const sub = subOf(token);
      const organization = {
        ...group(null, body.slug, body.name, sub),
        owner: sub,
      };
      this.organizations.push(organization);
      this.memberships.push({
        id: randomUUID(),
        organizationId: organization.id,
        subject: sub,
        roles: ['owner'],
      });
      return { id: organization.id, createdBy: sub };
    });
  }

  ownedOrganizationBySlug(
    token: string,
    sub: string,
    slug: string,
  ): Promise<string | null> {
    return this.run('ownedOrganizationBySlug', token, () => {
      const organization = this.organizations.find((o) => o.slug === slug);
      return organization?.owner === sub ? organization.id : null;
    });
  }

  createDepartment(
    token: string,
    organizationId: string,
    body: { name: string; slug: string },
  ): Promise<Created> {
    return this.create(
      'createDepartment',
      'department',
      token,
      organizationId,
      body,
    );
  }

  createTeam(
    token: string,
    organizationId: string,
    body: { name: string; slug: string; departmentIds: string[] },
  ): Promise<Created> {
    return this.create('createTeam', 'team', token, organizationId, body);
  }

  createProject(
    token: string,
    organizationId: string,
    body: { name: string; slug: string; departmentId: string | null },
  ): Promise<Created> {
    return this.create('createProject', 'project', token, organizationId, body);
  }

  findBySlug(
    token: string,
    organizationId: string,
    kind: GroupKind,
    slug: string,
  ): Promise<Created | null> {
    return this.run('findBySlug', token, () => {
      const found = this.groups.find(
        (g) =>
          g.kind === kind &&
          g.organizationId === organizationId &&
          g.slug === slug,
      );
      return found ? { id: found.id, createdBy: found.createdBy } : null;
    });
  }

  createPerson(
    token: string,
    organizationId: string,
    body: { name: string; email: string; departmentIds: string[] },
  ): Promise<CreatedPerson> {
    return this.run('createPerson', token, () => {
      if (
        this.persons.some(
          (p) => p.organizationId === organizationId && p.email === body.email,
        )
      ) {
        throw conflict('PERSON_EMAIL_TAKEN');
      }
      const person = {
        id: randomUUID(),
        userId: this.signedUp.get(body.email) ?? null,
        organizationId,
        email: body.email,
        departmentIds: body.departmentIds,
      };
      this.persons.push(person);
      return { id: person.id, userId: person.userId };
    });
  }

  findPersonByEmail(
    token: string,
    organizationId: string,
    email: string,
  ): Promise<CreatedPerson | null> {
    return this.run('findPersonByEmail', token, () => {
      const found = this.persons.find(
        (p) => p.organizationId === organizationId && p.email === email,
      );
      return found ? { id: found.id, userId: found.userId } : null;
    });
  }

  createMembership(
    token: string,
    organizationId: string,
    body: { subject: string; roles: string[] },
  ): Promise<{ id: string }> {
    return this.run('createMembership', token, () => {
      if (
        this.memberships.some(
          (m) =>
            m.organizationId === organizationId && m.subject === body.subject,
        )
      ) {
        throw conflict('MEMBERSHIP_EXISTS');
      }
      const membership = { id: randomUUID(), organizationId, ...body };
      this.memberships.push(membership);
      return { id: membership.id };
    });
  }

  private create(
    method: keyof PolisGateway,
    kind: GroupKind,
    token: string,
    organizationId: string,
    body: {
      name: string;
      slug: string;
      departmentIds?: string[];
      departmentId?: string | null;
    },
  ): Promise<Created> {
    return this.run(method, token, () => {
      if (
        this.groups.some(
          (g) =>
            g.kind === kind &&
            g.organizationId === organizationId &&
            g.slug === body.slug,
        )
      ) {
        throw conflict(`${kind.toUpperCase()}_SLUG_TAKEN`);
      }
      const created = {
        ...group(organizationId, body.slug, body.name, subOf(token)),
        kind,
        departmentIds: body.departmentIds ?? [],
        departmentId: body.departmentId ?? null,
      };
      this.groups.push(created);
      return { id: created.id, createdBy: created.createdBy };
    });
  }

  private async run<T>(
    method: string,
    token: string,
    call: () => T,
  ): Promise<T> {
    await Promise.resolve();
    this.tokens.push(token);
    const failure = this.failures.get(method);
    this.failures.delete(method);
    if (failure === 'unavailable') throw unavailable();
    const result = call();
    if (failure === 'lost') throw unavailable();
    return result;
  }
}

/**
 * The token's `sub`: a test JWT's (e2e tests), or `<sub>` /
 * `<sub>@<organizationId>` in unit tests.
 */
export function subOf(token: string): string {
  const parts = token.split('.');
  if (parts.length === 3) {
    const claims = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as { sub: string };
    return claims.sub;
  }
  return token.split('@')[0];
}

function group(
  organizationId: string | null,
  slug: string,
  name: string,
  createdBy: string,
): Group {
  return {
    id: randomUUID(),
    organizationId: organizationId ?? '',
    slug,
    name,
    createdBy,
    departmentIds: [],
    departmentId: null,
  };
}

function conflict(code: string): ProblemException {
  return new ProblemException(409, code, `Polis: ${code}`, {
    upstream: 'polis',
  });
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException('Polis can’t be reached right now.');
}

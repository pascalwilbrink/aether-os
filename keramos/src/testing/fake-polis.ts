import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FakePistis } from './fake-pistis.js';

interface FakeOrganization {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'deleting';
}

interface FakeProject {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  description?: string;
  version?: number;
}

/**
 * A minimal Polis for Keramos's tests, answering as the contract says
 * (`../contracts/polis.openapi.yaml`): the caller's own memberships, an
 * organization with a token for it, creating one (the caller its owner) and
 * an organization's projects.
 * Memberships are the fake Pistis's person's roles (and its API keys'
 * service accounts), so a sign-in and Polis agree. Tokens are read, not
 * verified: verifying is the services' job, tested there.
 */
export class FakePolis {
  readonly organizations = new Map<string, FakeOrganization>();
  /** Projects by organization ID. */
  readonly projects = new Map<string, FakeProject[]>();
  readonly requests: string[] = [];
  /** Set to answer every request with this status (a problem document). */
  failWith: number | undefined;
  private server?: Server;
  url = '';

  constructor(private readonly pistis: FakePistis) {}

  /** An organization the person is a member of with these roles. */
  add(
    organization: Omit<FakeOrganization, 'status'> &
      Partial<Pick<FakeOrganization, 'status'>>,
    roles: string[] = ['member'],
  ): void {
    this.organizations.set(organization.id, {
      status: 'active',
      ...organization,
    });
    if (roles.length) this.pistis.person.roles[organization.id] = roles;
  }

  /** A project in an organization, readable by the person. */
  addProject(
    organizationId: string,
    project: Omit<FakeProject, 'status'> & Partial<Pick<FakeProject, 'status'>>,
  ): void {
    this.projects.set(organizationId, [
      ...(this.projects.get(organizationId) ?? []),
      { status: 'active', ...project },
    ]);
  }

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      this.handle(request)
        .then(({ status, body }) => {
          response
            .writeHead(status, {
              'content-type':
                status >= 400 ? 'application/problem+json' : 'application/json',
            })
            .end(JSON.stringify(body));
        })
        .catch((error: unknown) => response.writeHead(500).end(String(error)));
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(0, '127.0.0.1', resolve),
    );
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server?.closeAllConnections();
      this.server?.close(() => resolve());
    });
  }

  private async handle(
    request: IncomingMessage,
  ): Promise<{ status: number; body: unknown }> {
    const url = new URL(request.url ?? '/', this.url);
    const body = await read(request);
    this.requests.push(`${request.method} ${url.pathname}`);
    const problem = (status: number, code: string, detail: string) => ({
      status,
      body: {
        type: `urn:aether-os:problem:${code.toLowerCase().replace(/_/g, '-')}`,
        title: code,
        status,
        detail,
        instance: url.pathname,
        code,
        traceId: 'trace-1',
        errors: [],
      },
    });
    if (this.failWith)
      return problem(this.failWith, 'UNAVAILABLE', 'Polis is having a moment.');

    const claims = claimsOf(request.headers.authorization);
    if (!claims) return problem(401, 'UNAUTHENTICATED', 'No token.');

    if (request.method === 'GET' && url.pathname === '/v1/memberships') {
      const subject = url.searchParams.get('subject');
      const subjectType = url.searchParams.get('subjectType');
      if (subject !== claims.sub)
        return problem(403, 'FORBIDDEN', "Only one's own memberships.");
      const roles: Record<string, string[]> =
        subjectType === 'service_account'
          ? Object.fromEntries(
              [...this.pistis.apiKeys.values()]
                .filter((account) => account.sub === subject)
                .map((account) => [account.organizationId, ['member']]),
            )
          : subject === this.pistis.person.sub
            ? this.pistis.person.roles
            : {};
      // One per page, to follow the cursors.
      const all = Object.entries(roles).filter(([id]) =>
        this.organizations.has(id),
      );
      const at = Number(url.searchParams.get('cursor') ?? 0);
      const items = all.slice(at, at + 1).map(([id, r]) => {
        const organization = this.organizations.get(id)!;
        return {
          id: `membership-of-${id}`,
          organizationId: id,
          subjectType,
          subject,
          roles: r,
          version: 1,
          createdBy: subject,
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          organization: { name: organization.name, slug: organization.slug },
        };
      });
      return {
        status: 200,
        body: {
          items,
          nextCursor: at + 1 < all.length ? String(at + 1) : null,
        },
      };
    }

    const one = url.pathname.match(/^\/v1\/organizations\/([^/]+)$/);
    if (request.method === 'GET' && one) {
      const id = one[1]!;
      if (claims.org_id !== id)
        return problem(
          403,
          'FORBIDDEN',
          'Not with a token for another organization.',
        );
      const organization = this.organizations.get(id);
      if (!organization)
        return problem(404, 'NOT_FOUND', 'No such organization.');
      return { status: 200, body: this.response(organization) };
    }

    const projects = url.pathname.match(
      /^\/v1\/organizations\/([^/]+)\/projects$/,
    );
    if (request.method === 'GET' && projects) {
      const id = projects[1]!;
      if (claims.org_id !== id)
        return problem(
          403,
          'FORBIDDEN',
          'Not with a token for another organization.',
        );
      // One per page, to follow the cursors.
      const all = this.projects.get(id) ?? [];
      const at = Number(url.searchParams.get('cursor') ?? 0);
      return {
        status: 200,
        body: {
          items: all
            .slice(at, at + 1)
            .map((project) => this.projectResponse(id, project)),
          nextCursor: at + 1 < all.length ? String(at + 1) : null,
        },
      };
    }

    if (request.method === 'POST' && projects) {
      const id = projects[1]!;
      if (claims.org_id !== id)
        return problem(
          403,
          'FORBIDDEN',
          'Not with a token for another organization.',
        );
      const { name, slug, description } = JSON.parse(body) as {
        name: string;
        slug: string;
        description: string;
      };
      if ((this.projects.get(id) ?? []).some((p) => p.slug === slug))
        return problem(409, 'SLUG_TAKEN', `The slug "${slug}" is taken.`);
      const project = { id: randomUUID(), name, slug, description };
      this.addProject(id, project);
      return {
        status: 201,
        body: this.projectResponse(id, this.project(id, project.id)!),
      };
    }

    const oneProject = url.pathname.match(
      /^\/v1\/organizations\/([^/]+)\/projects\/([^/]+)(\/archive)?$/,
    );
    if (oneProject) {
      const [, id, projectId, archive] = oneProject as unknown as string[];
      if (claims.org_id !== id)
        return problem(
          403,
          'FORBIDDEN',
          'Not with a token for another organization.',
        );
      const project = this.project(id!, projectId!);
      if (!project) return problem(404, 'NOT_FOUND', 'No such project.');
      if (request.method === 'GET' && !archive)
        return { status: 200, body: this.projectResponse(id!, project) };
      if (request.method === 'POST' && archive) {
        const ifMatch = request.headers['if-match'];
        if (ifMatch && ifMatch !== `"${project.version ?? 1}"`)
          return problem(412, 'VERSION_MISMATCH', 'It has changed since.');
        if (project.status !== 'archived') {
          project.status = 'archived';
          project.version = (project.version ?? 1) + 1;
        }
        return { status: 200, body: this.projectResponse(id!, project) };
      }
    }

    if (request.method === 'POST' && url.pathname === '/v1/organizations') {
      if (claims.sub_type !== 'user')
        return problem(403, 'FORBIDDEN', 'Only people create organizations.');
      const { name, slug } = JSON.parse(body) as { name: string; slug: string };
      if (![...this.organizations.values()].every((o) => o.slug !== slug))
        return problem(409, 'SLUG_TAKEN', `The slug "${slug}" is taken.`);
      const organization = {
        id: randomUUID(),
        name,
        slug,
        status: 'active' as const,
      };
      this.add(organization, ['owner']);
      return { status: 201, body: this.response(organization) };
    }
    return problem(404, 'NOT_FOUND', 'No such route.');
  }

  private project(
    organizationId: string,
    projectId: string,
  ): FakeProject | undefined {
    return this.projects.get(organizationId)?.find((p) => p.id === projectId);
  }

  private projectResponse(organizationId: string, project: FakeProject) {
    return {
      description: '',
      ...project,
      organizationId,
      departmentId: null,
      createdBy: this.pistis.person.sub,
      createdAt: '2026-12-30T10:00:00.000Z',
      updatedAt: '2026-12-30T10:00:00.000Z',
      version: project.version ?? 1,
    };
  }

  private response(organization: FakeOrganization) {
    return {
      ...organization,
      deleteAfter: null,
      createdBy: this.pistis.person.sub,
      createdAt: '2026-12-30T10:00:00.000Z',
      updatedAt: '2026-12-30T10:00:00.000Z',
      version: 1,
    };
  }
}

function claimsOf(
  authorization: string | undefined,
): Record<string, unknown> | undefined {
  const token = authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return undefined;
  try {
    return JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function read(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => (data += chunk));
    request.on('end', () => resolve(data));
    request.on('error', reject);
  });
}

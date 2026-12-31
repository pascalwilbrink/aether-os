import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const AT = '2026-12-30T10:00:00.000Z';

interface FakeVersion {
  id: string;
  version: number;
  status: 'draft' | 'published' | 'deprecated';
  body: Record<string, unknown>;
}

interface FakeAgent {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  latestVersionId: string | null;
  version: number;
  versions: FakeVersion[];
}

interface FakeEvent {
  sequence: number;
  type: 'log' | 'model_call' | 'tool_call';
  level: 'info' | 'warn' | 'error';
  message: string;
  toolName: string | null;
}

interface FakeExecution {
  id: string;
  number: number;
  endedAt: string | null;
  events: FakeEvent[];
}

interface FakeTask {
  organizationId: string;
  projectId: string;
  body: Record<string, unknown>;
  id: string;
  status: string;
  failureReason: string | null;
  executions: FakeExecution[];
  /** The statuses it goes through, one per read of the task. */
  plan: string[];
}

interface FakeItem {
  id: string;
  projectId: string;
  type: string;
  title: string;
  body: string;
  status: string;
  tags: string[];
  fileId?: string;
}

interface FakeFile {
  id: string;
  projectId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  status: 'pending' | 'available';
  uploaded?: Buffer;
}

/**
 * Agora, Hephaestus, Seshat and Loculus for Keramos's tests, on one server
 * (their routes don't overlap), answering as their contracts say for the
 * calls Keramos makes, with the organization's token only. Loculus's signed
 * uploads come back to the same server (`/storage/…`), as to its storage.
 * Tokens are read, not verified (the services verify them, tested there).
 */
export class FakeServices {
  readonly agents = new Map<string, FakeAgent[]>();
  readonly tasks = new Map<string, FakeTask>();
  readonly items: FakeItem[] = [];
  readonly files = new Map<string, FakeFile>();
  readonly requests: string[] = [];
  /** Each created task's body and the Idempotency-Key it came with. */
  readonly created: { body: Record<string, unknown>; key: string }[] = [];
  /** The statuses a new task goes through, one per read of it. */
  taskPlan = ['running', 'verifying', 'succeeded'];
  failureReason = 'agent_failed';
  private server?: Server;
  url = '';

  /** An agent with versions (`published` makes the last one the published one). */
  addAgent(
    organizationId: string,
    agent: { name: string; id?: string; status?: 'active' | 'archived' },
    versions: FakeVersion['status'][] = [],
  ): FakeAgent {
    const made: FakeAgent = {
      id: agent.id ?? randomUUID(),
      name: agent.name,
      description: '',
      status: agent.status ?? 'active',
      latestVersionId: null,
      version: 1,
      versions: [],
    };
    for (const status of versions) {
      const version = this.newVersion(made, {});
      version.status = status;
      if (status === 'published') made.latestVersionId = version.id;
    }
    this.agents.set(organizationId, [
      ...(this.agents.get(organizationId) ?? []),
      made,
    ]);
    return made;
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
            .end(body === undefined ? '' : JSON.stringify(body));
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

  private newVersion(
    agent: FakeAgent,
    body: Record<string, unknown>,
  ): FakeVersion {
    const version: FakeVersion = {
      id: randomUUID(),
      version: agent.versions.length + 1,
      status: 'draft',
      body: {
        instructions: 'Do the work.',
        model: { provider: 'anthropic', model: 'claude' },
        capabilities: [],
        tools: [],
        skills: [],
        runtime: {
          provider: 'mastra',
          executionMode: 'standard',
          sandboxRequired: false,
        },
        ...body,
      },
    };
    agent.versions.push(version);
    agent.version += 1;
    return version;
  }

  private agentResponse(organizationId: string, agent: FakeAgent) {
    const { versions: _versions, ...rest } = agent;
    return {
      ...rest,
      organizationId,
      evaluation: { regressionSuiteId: null },
      createdBy: 'someone',
      createdAt: AT,
      updatedAt: AT,
    };
  }

  private versionResponse(
    organizationId: string,
    agent: FakeAgent,
    version: FakeVersion,
  ) {
    return {
      ...version.body,
      id: version.id,
      agentId: agent.id,
      organizationId,
      version: version.version,
      status: version.status,
      policySetVersionId: null,
      trial: null,
      createdBy: 'someone',
      createdAt: AT,
      publishedAt: version.status === 'draft' ? null : AT,
    };
  }

  private taskResponse(task: FakeTask) {
    return {
      ...task.body,
      id: task.id,
      organizationId: task.organizationId,
      projectId: task.projectId,
      status: task.status,
      failureReason: task.status === 'failed' ? task.failureReason : null,
      primaryArtifactId: task.status === 'succeeded' ? 'artifact-1' : null,
      pausedFor: task.status === 'paused' ? 'project' : null,
      attempt: 1,
    };
  }

  /** A task read: one step of its plan, with an execution's activity on the way. */
  private advance(task: FakeTask): void {
    const next = task.plan.shift();
    if (!next) return;
    task.status = next;
    let execution = task.executions.at(-1);
    if (next === 'running' && !execution) {
      execution = {
        id: randomUUID(),
        number: 1,
        endedAt: null,
        events: [],
      };
      task.executions.push(execution);
    }
    if (!execution || execution.endedAt) return;
    const event = (
      type: FakeEvent['type'],
      message: string,
      toolName: string | null = null,
      level: FakeEvent['level'] = 'info',
    ) =>
      execution.events.push({
        sequence: execution.events.length + 1,
        type,
        level,
        message,
        toolName,
      });
    if (next === 'running') {
      event('log', 'Started the agent.');
      event('model_call', 'Called the model.');
      event('tool_call', 'Searched the knowledge.', 'search_knowledge');
    } else if (next === 'failed') {
      event('log', 'The agent gave up.', null, 'error');
    } else {
      event('log', `Moved to ${next}.`);
    }
    if (['succeeded', 'failed', 'cancelled', 'awaiting_review'].includes(next))
      execution.endedAt = AT;
  }

  private async handle(
    request: IncomingMessage,
  ): Promise<{ status: number; body?: unknown }> {
    const url = new URL(request.url ?? '/', this.url);
    const raw = await readBytes(request);
    this.requests.push(`${request.method} ${url.pathname}`);
    const problem = (status: number, code: string, detail: string) => ({
      status,
      body: {
        type: `urn:aether-os:problem:${code.toLowerCase()}`,
        title: code,
        status,
        detail,
        code,
        traceId: 'trace-2',
      },
    });

    // Loculus's storage: the signed URL, no token.
    const storage = url.pathname.match(/^\/storage\/([^/]+)$/);
    if (storage && request.method === 'PUT') {
      const file = this.files.get(storage[1]!);
      if (!file) return problem(404, 'NOT_FOUND', 'No such upload.');
      if (request.headers['content-type'] !== file.contentType)
        return problem(403, 'SIGNATURE', 'Not the type it was signed for.');
      file.uploaded = raw;
      return { status: 200 };
    }

    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return problem(401, 'UNAUTHENTICATED', 'No token.');
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    ) as Record<string, unknown>;
    const org = url.pathname.match(/^\/v1\/organizations\/([^/]+)\//)?.[1];
    if (!org || claims.org_id !== org)
      return problem(
        403,
        'FORBIDDEN',
        'Not with a token for another organization.',
      );
    const json = () => JSON.parse(raw.toString('utf8')) as Record<string, any>;
    const path = url.pathname.slice(`/v1/organizations/${org}`.length);
    const route = (pattern: RegExp) => path.match(pattern);
    let m: RegExpMatchArray | null;

    // Agora.
    const agents = this.agents.get(org) ?? [];
    if (path === '/agents' && request.method === 'GET')
      return {
        status: 200,
        body: {
          items: agents.map((a) => this.agentResponse(org, a)),
          nextCursor: null,
        },
      };
    if (path === '/agents' && request.method === 'POST') {
      const { name, description } = json();
      const agent = this.addAgent(org, { name });
      agent.description = description;
      return { status: 201, body: this.agentResponse(org, agent) };
    }
    if ((m = route(/^\/agents\/([^/]+)(\/.*)?$/))) {
      const agent = agents.find((a) => a.id === m![1]);
      if (!agent) return problem(404, 'NOT_FOUND', 'No such agent.');
      const rest = m[2] ?? '';
      if (!rest && request.method === 'GET')
        return { status: 200, body: this.agentResponse(org, agent) };
      if (rest === '/archive' && request.method === 'POST') {
        if (request.headers['if-match'] !== `"${agent.version}"`)
          return problem(412, 'VERSION_MISMATCH', 'It has changed since.');
        agent.status = 'archived';
        agent.version += 1;
        return { status: 200, body: this.agentResponse(org, agent) };
      }
      if (rest === '/versions' && request.method === 'GET')
        return {
          status: 200,
          body: {
            items: [...agent.versions]
              .reverse()
              .map((v) => this.versionResponse(org, agent, v)),
            nextCursor: null,
          },
        };
      if (rest === '/versions' && request.method === 'POST') {
        const body = json();
        if (body.model?.model === 'unknown')
          return problem(409, 'MODEL_NOT_AVAILABLE', 'No such model in Pylon.');
        return {
          status: 201,
          body: this.versionResponse(org, agent, this.newVersion(agent, body)),
        };
      }
      const action = rest.match(/^\/versions\/([^/]+)\/(publish|deprecate)$/);
      if (action && request.method === 'POST') {
        const version = agent.versions.find((v) => v.id === action[1]);
        if (!version) return problem(404, 'NOT_FOUND', 'No such version.');
        if (action[2] === 'publish') {
          if (version.status === 'deprecated')
            return problem(
              409,
              'AGENT_VERSION_INVALID_TRANSITION',
              'Deprecated.',
            );
          if (version.status === 'draft') {
            const previous = agent.versions.find(
              (v) => v.id === agent.latestVersionId,
            );
            if (previous) previous.status = 'deprecated';
            version.status = 'published';
            agent.latestVersionId = version.id;
            agent.version += 1;
          }
        } else {
          if (version.status === 'draft')
            return problem(409, 'AGENT_VERSION_INVALID_TRANSITION', 'A draft.');
          if (version.status === 'published') {
            version.status = 'deprecated';
            agent.latestVersionId = null;
            agent.version += 1;
          }
        }
        return {
          status: 200,
          body: this.versionResponse(org, agent, version),
        };
      }
    }

    // Hephaestus.
    if (
      (m = route(/^\/projects\/([^/]+)\/tasks$/)) &&
      request.method === 'POST'
    ) {
      const key = request.headers['idempotency-key'];
      if (typeof key !== 'string')
        return problem(400, 'VALIDATION', 'Idempotency-Key is required.');
      const body = json();
      this.created.push({ body, key });
      const agent = agents.find((a) => a.id === body.agentId);
      if (!agent?.latestVersionId && !body.agentVersionId)
        return problem(
          409,
          'AGENT_NOT_PUBLISHED',
          'It has no published version.',
        );
      const task: FakeTask = {
        organizationId: org,
        projectId: m[1]!,
        body,
        id: randomUUID(),
        status: 'queued',
        failureReason: this.failureReason,
        executions: [],
        plan: [...this.taskPlan],
      };
      this.tasks.set(task.id, task);
      return { status: 201, body: this.taskResponse(task) };
    }
    if ((m = route(/^\/projects\/([^/]+)\/tasks\/([^/]+)(\/.*)?$/))) {
      const task = this.tasks.get(m[2]!);
      if (!task || task.projectId !== m[1])
        return problem(404, 'NOT_FOUND', 'No such task.');
      const rest = m[3] ?? '';
      if (!rest) {
        this.advance(task);
        return { status: 200, body: this.taskResponse(task) };
      }
      if (rest === '/executions')
        return {
          status: 200,
          body: {
            items: [...task.executions].reverse().map((e) => ({
              id: e.id,
              taskId: task.id,
              attempt: 1,
              number: e.number,
              status: e.endedAt ? 'completed' : 'running',
              endedAt: e.endedAt,
              summary: null,
            })),
            nextCursor: null,
          },
        };
      const events = rest.match(/^\/executions\/([^/]+)\/events$/);
      const execution = task.executions.find((e) => e.id === events?.[1]);
      if (execution) {
        const after = Number(url.searchParams.get('after') ?? 0);
        const items = execution.events
          .filter((e) => e.sequence > after)
          .slice(0, 2)
          .map((e) => ({
            ...e,
            input: null,
            output: null,
            text: null,
            inputTokens: null,
            outputTokens: null,
            createdAt: AT,
          }));
        return {
          status: 200,
          body: {
            items,
            nextAfter: items.at(-1)?.sequence ?? after,
            executionStatus: execution.endedAt ? 'completed' : 'running',
          },
        };
      }
    }

    // Seshat.
    if (
      (m = route(/^\/projects\/([^/]+)\/knowledge\/search$/)) &&
      request.method === 'POST'
    ) {
      const { query, types, includeProposed } = json();
      const words = String(query).toLowerCase().split(/\s+/);
      const results = this.items
        .filter((i) => i.projectId === m![1])
        .filter((i) => !types || types.includes(i.type))
        .filter((i) => includeProposed || i.status === 'accepted')
        .filter((i) =>
          words.some((w) => `${i.title} ${i.body}`.toLowerCase().includes(w)),
        )
        .map((i) => ({
          item: this.itemResponse(org, i),
          passage: i.body,
          score: 1,
          matchedBy: ['keyword'],
        }));
      return { status: 200, body: { results, semantic: false } };
    }
    if (
      (m = route(/^\/projects\/([^/]+)\/knowledge\/documents$/)) &&
      request.method === 'POST'
    ) {
      const { fileId, title, tags } = json();
      const file = this.files.get(fileId);
      if (!file || file.status !== 'available' || file.projectId !== m[1])
        return problem(409, 'FILE_UNAVAILABLE', 'No such file available.');
      const item: FakeItem = {
        id: randomUUID(),
        projectId: m[1]!,
        type: 'document',
        title: title ?? file.fileName,
        body: '',
        status: 'accepted',
        tags: tags ?? [],
        fileId,
      };
      this.items.push(item);
      return { status: 201, body: this.itemResponse(org, item) };
    }

    // Loculus.
    if (
      (m = route(/^\/projects\/([^/]+)\/files$/)) &&
      request.method === 'POST'
    ) {
      const { fileName, contentType, sizeBytes, sha256 } = json();
      const file: FakeFile = {
        id: randomUUID(),
        projectId: m[1]!,
        fileName,
        contentType,
        sizeBytes,
        sha256,
        status: 'pending',
      };
      this.files.set(file.id, file);
      return {
        status: 201,
        body: {
          file: this.fileResponse(org, file),
          upload: {
            url: `${this.url}/storage/${file.id}`,
            method: 'PUT',
            headers: { 'content-type': contentType },
            expiresAt: AT,
          },
        },
      };
    }
    if (
      (m = route(/^\/projects\/([^/]+)\/files\/([^/]+)\/complete$/)) &&
      request.method === 'POST'
    ) {
      const file = this.files.get(m[2]!);
      if (!file) return problem(404, 'NOT_FOUND', 'No such file.');
      const uploaded = file.uploaded;
      if (
        !uploaded ||
        uploaded.byteLength !== file.sizeBytes ||
        createHash('sha256').update(uploaded).digest('hex') !== file.sha256
      )
        return problem(409, 'FILE_UPLOAD_INCOMPLETE', 'Not as declared.');
      file.status = 'available';
      return { status: 200, body: this.fileResponse(org, file) };
    }

    return problem(404, 'NOT_FOUND', 'No such route.');
  }

  private itemResponse(organizationId: string, item: FakeItem) {
    const file = item.fileId ? this.files.get(item.fileId) : undefined;
    return {
      ...item,
      organizationId,
      departmentId: null,
      version: 1,
      revision: 1,
      document: file
        ? {
            fileId: file.id,
            fileName: file.fileName,
            contentType: file.contentType,
            sizeBytes: file.sizeBytes,
            sha256: file.sha256,
            repository: null,
            indexing: {
              status:
                file.contentType === 'application/octet-stream'
                  ? 'unsupported'
                  : 'pending',
              chunkCount: 0,
              error: null,
              indexedAt: null,
            },
          }
        : null,
    };
  }

  private fileResponse(organizationId: string, file: FakeFile) {
    const { uploaded: _uploaded, ...rest } = file;
    return { ...rest, organizationId, createdBy: 'someone', createdAt: AT };
  }
}

function readBytes(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

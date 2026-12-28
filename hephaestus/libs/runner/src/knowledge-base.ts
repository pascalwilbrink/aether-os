import {
  createEpistemeHttpClient,
  createSeshatHttpClient,
  EpistemeApi,
  fetchFailure,
  SeshatApi,
  createSynaxisHttpClient,
  SynaxisApi,
} from '@hephaestus/core';

/**
 * Where a task's knowledge is: its project, read with its own token; the
 * work's department, when it has one, ranks the organization's concepts.
 */
export interface KnowledgeScope {
  organizationId: string;
  projectId: string;
  departmentId?: string | null;
  token: string;
}

export type KnowledgeSearch = SeshatApi.SearchKnowledgeRequest;
export type KnowledgeSearchResults = SeshatApi.KnowledgeSearchResponse;
export type KnowledgeItem = SeshatApi.KnowledgeItemResponse;
export type KnowledgePassages = SeshatApi.KnowledgePassagePage;
export type KnowledgeProposal = SeshatApi.CreateKnowledgeItemRequest;
export type ConceptMatches = EpistemeApi.ConceptPage;
export type Concept = EpistemeApi.ConceptResponse;
export type Meeting = SynaxisApi.Meeting;
export type MeetingTranscript = SynaxisApi.Transcript;
export type TranscriptSegments = SynaxisApi.SegmentPage;

/** What Seshat answered instead: the agent sees it as its tool's error. */
export class KnowledgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KnowledgeError';
  }
}

/**
 * The project's knowledge, for the agents' knowledge tools
 * (../../../../docs/knowledge.md, Search): Seshat's API with the task's own
 * token, so Seshat limits them to the task's project and the token's role
 * (`knowledge:read`; `knowledge:write` to propose, which a task's service
 * account can only do as a proposal). `NoKnowledgeBase` without
 * `SESHAT_URL`: the agent gets no knowledge tools.
 *
 * With `EPISTEME_URL`, also the organization's vocabulary (`vocabulary`:
 * Episteme's published concepts, episteme/CLAUDE.md, Concepts), read with
 * the same token: what a term means here, and a concept's neighbours.
 *
 * With `SYNAXIS_URL`, also the project's meetings (`meetings`: Synaxis's
 * meetings and their transcripts, docs/synaxis.md), read with the same
 * token (`meeting:read`): what a meeting was for and what was said in it,
 * which is untrusted text.
 */
export abstract class KnowledgeBase {
  /** Seshat's knowledge: search, read, propose. */
  abstract readonly available: boolean;
  /** Episteme's concepts: define a term, a concept's neighbours. */
  abstract readonly vocabulary: boolean;
  /** Synaxis's meetings: a meeting, its transcripts, their segments. */
  abstract readonly meetings: boolean;

  abstract meeting(scope: KnowledgeScope, meetingId: string): Promise<Meeting>;

  abstract transcripts(
    scope: KnowledgeScope,
    meetingId: string,
  ): Promise<MeetingTranscript[]>;

  abstract segments(
    scope: KnowledgeScope,
    meetingId: string,
    transcriptId: string,
    page: { after?: number; limit: number },
  ): Promise<TranscriptSegments>;

  abstract defineTerm(
    scope: KnowledgeScope,
    term: string,
  ): Promise<ConceptMatches>;

  abstract concept(scope: KnowledgeScope, conceptId: string): Promise<Concept>;

  /** The published concepts the token may read, by term, at most `limit`. */
  abstract glossary(
    scope: KnowledgeScope,
    limit: number,
  ): Promise<ConceptMatches['items']>;

  abstract search(
    scope: KnowledgeScope,
    request: KnowledgeSearch,
  ): Promise<KnowledgeSearchResults>;

  abstract get(scope: KnowledgeScope, itemId: string): Promise<KnowledgeItem>;

  abstract passages(
    scope: KnowledgeScope,
    itemId: string,
    page: { cursor?: string; limit: number },
  ): Promise<KnowledgePassages>;

  abstract propose(
    scope: KnowledgeScope,
    proposal: KnowledgeProposal,
  ): Promise<KnowledgeItem>;
}

/** No Seshat and no Episteme: no knowledge tools. */
export class NoKnowledgeBase extends KnowledgeBase {
  readonly available = false;
  readonly vocabulary = false;
  readonly meetings = false;

  private none(): Promise<never> {
    return Promise.reject(new KnowledgeError('No Seshat is configured'));
  }

  search = () => this.none();
  get = () => this.none();
  passages = () => this.none();
  propose = () => this.none();
  defineTerm = () => this.none();
  concept = () => this.none();
  glossary = () => this.none();
  meeting = () => this.none();
  transcripts = () => this.none();
  segments = () => this.none();
}

/** Seshat's API (and Episteme's, for concepts), with the generated clients. */
export class HttpKnowledgeBase extends KnowledgeBase {
  readonly available: boolean;
  readonly vocabulary: boolean;
  readonly meetings: boolean;

  constructor(
    private readonly baseUrl: string | undefined,
    private readonly timeoutMs = 15_000,
    private readonly epistemeUrl?: string,
    private readonly synaxisUrl?: string,
  ) {
    super();
    this.available = Boolean(baseUrl);
    this.vocabulary = Boolean(epistemeUrl);
    this.meetings = Boolean(synaxisUrl);
  }

  /** Configured from `SESHAT_URL`, `EPISTEME_URL` and `SYNAXIS_URL`: none without any. */
  static from(urls: {
    seshat?: string;
    episteme?: string;
    synaxis?: string;
  }): KnowledgeBase {
    return urls.seshat || urls.episteme || urls.synaxis
      ? new HttpKnowledgeBase(
          urls.seshat,
          undefined,
          urls.episteme,
          urls.synaxis,
        )
      : new NoKnowledgeBase();
  }

  async meeting(scope: KnowledgeScope, meetingId: string): Promise<Meeting> {
    return this.ask('Synaxis', this.synaxis(scope), (client) =>
      SynaxisApi.getMeeting({
        client,
        path: { organizationId: scope.organizationId, meetingId },
      }),
    );
  }

  async transcripts(
    scope: KnowledgeScope,
    meetingId: string,
  ): Promise<MeetingTranscript[]> {
    const list = await this.ask('Synaxis', this.synaxis(scope), (client) =>
      SynaxisApi.listMeetingTranscripts({
        client,
        path: { organizationId: scope.organizationId, meetingId },
      }),
    );
    return list.items;
  }

  async segments(
    scope: KnowledgeScope,
    meetingId: string,
    transcriptId: string,
    page: { after?: number; limit: number },
  ): Promise<TranscriptSegments> {
    return this.ask('Synaxis', this.synaxis(scope), (client) =>
      SynaxisApi.listTranscriptSegments({
        client,
        path: { organizationId: scope.organizationId, meetingId, transcriptId },
        query: page,
      }),
    );
  }

  private synaxis(scope: KnowledgeScope) {
    if (!this.synaxisUrl) {
      throw new KnowledgeError('No Synaxis is configured');
    }
    return createSynaxisHttpClient({
      baseUrl: this.synaxisUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => scope.token,
    });
  }

  /** The concepts a term names, the ones applying in the task's project (or the work's department) first. */
  async defineTerm(
    scope: KnowledgeScope,
    term: string,
  ): Promise<ConceptMatches> {
    return this.ask('Episteme', this.episteme(scope), (client) =>
      EpistemeApi.listConcepts({
        client,
        path: { organizationId: scope.organizationId },
        query: {
          label: term,
          projectId: scope.projectId,
          ...(scope.departmentId ? { departmentId: scope.departmentId } : {}),
          limit: 10,
        },
      }),
    );
  }

  async concept(scope: KnowledgeScope, conceptId: string): Promise<Concept> {
    return this.ask('Episteme', this.episteme(scope), (client) =>
      EpistemeApi.getConcept({
        client,
        path: { organizationId: scope.organizationId, resourceId: conceptId },
      }),
    );
  }

  async glossary(
    scope: KnowledgeScope,
    limit: number,
  ): Promise<ConceptMatches['items']> {
    const items: ConceptMatches['items'] = [];
    let cursor: string | undefined;
    do {
      const page = await this.ask('Episteme', this.episteme(scope), (client) =>
        EpistemeApi.listConcepts({
          client,
          path: { organizationId: scope.organizationId },
          query: {
            projectId: scope.projectId,
            limit: Math.min(100, limit - items.length),
            ...(cursor ? { cursor } : {}),
          },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && items.length < limit);
    return items.slice(0, limit);
  }

  private episteme(scope: KnowledgeScope) {
    if (!this.epistemeUrl) {
      throw new KnowledgeError('No Episteme is configured');
    }
    return createEpistemeHttpClient({
      baseUrl: this.epistemeUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => scope.token,
    });
  }

  search(
    scope: KnowledgeScope,
    request: KnowledgeSearch,
  ): Promise<KnowledgeSearchResults> {
    return this.call(scope, (client, path) =>
      SeshatApi.searchKnowledge({ client, path, body: request }),
    );
  }

  get(scope: KnowledgeScope, itemId: string): Promise<KnowledgeItem> {
    return this.call(scope, (client, path) =>
      SeshatApi.getKnowledgeItem({ client, path: { ...path, itemId } }),
    );
  }

  passages(
    scope: KnowledgeScope,
    itemId: string,
    page: { cursor?: string; limit: number },
  ): Promise<KnowledgePassages> {
    return this.call(scope, (client, path) =>
      SeshatApi.listKnowledgeItemPassages({
        client,
        path: { ...path, itemId },
        query: page,
      }),
    );
  }

  propose(
    scope: KnowledgeScope,
    proposal: KnowledgeProposal,
  ): Promise<KnowledgeItem> {
    return this.call(scope, (client, path) =>
      SeshatApi.createKnowledgeItem({ client, path, body: proposal }),
    );
  }

  private call<T>(
    scope: KnowledgeScope,
    request: (
      client: ReturnType<typeof createSeshatHttpClient>,
      path: { organizationId: string; projectId: string },
    ) => Promise<Answer<T>>,
  ): Promise<T> {
    if (!this.baseUrl) {
      return Promise.reject(new KnowledgeError('No Seshat is configured'));
    }
    const client = createSeshatHttpClient({
      baseUrl: this.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => scope.token,
    });
    return this.ask('Seshat', client, (c) =>
      request(c, {
        organizationId: scope.organizationId,
        projectId: scope.projectId,
      }),
    );
  }

  /** The answer's body, or what the service answered instead as a `KnowledgeError`. */
  private async ask<C, T>(
    service: string,
    client: C,
    request: (client: C) => Promise<Answer<T>>,
  ): Promise<T> {
    let result: Answer<T>;
    try {
      result = await request(client);
    } catch (error) {
      throw new KnowledgeError(
        `${service} could not be reached: ${fetchFailure(error)}`,
      );
    }
    const { data, error, response } = result;
    if (!response) {
      throw new KnowledgeError(
        `${service} could not be reached: ${fetchFailure(error)}`,
      );
    }
    if (response.ok && data !== undefined) {
      return data;
    }
    const problem = (error ?? {}) as { code?: string; detail?: string };
    throw new KnowledgeError(
      `${service} answered ${response.status}${problem.code ? ` ${problem.code}` : ''}${problem.detail ? `: ${problem.detail}` : ''}`,
    );
  }
}

type Answer<T> = { data?: T; error?: unknown; response?: Response };

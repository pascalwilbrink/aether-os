import { ServiceUnavailableException } from '@nestjs/common';

import {
  pinnedOf,
  TaskContextInvalidError,
  TaskContextSource,
  type PinnedKnowledge,
} from '@hephaestus/tasks';
import {
  KnowledgeBase,
  KnowledgeError,
  type Concept,
  type ConceptMatches,
  type KnowledgeItem,
  type KnowledgePassages,
  type KnowledgeProposal,
  type KnowledgeScope,
  type KnowledgeSearch,
  type KnowledgeSearchResults,
  type Meeting,
  type MeetingTranscript,
  type TranscriptSegments,
} from '@hephaestus/runner';

/** A knowledge item as Seshat would return it. */
export function knowledgeItem(
  overrides: Partial<KnowledgeItem> & Pick<KnowledgeItem, 'id' | 'title'>,
): KnowledgeItem {
  const now = new Date().toISOString();
  return {
    organizationId: '00000000-0000-7000-8000-000000000001',
    projectId: '00000000-0000-7000-8000-000000000002',
    type: 'decision',
    body: '',
    status: 'accepted',
    version: 1,
    tags: [],
    references: [],
    source: { kind: 'person', taskId: null },
    supersedes: null,
    supersededBy: null,
    reviewBy: null,
    document: null,
    createdBy: 'user-1',
    updatedBy: 'user-1',
    acceptedBy: 'user-1',
    acceptedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as KnowledgeItem;
}

/**
 * Seshat as each test sets it up: off unless `available`; items by ID,
 * search results, passages; records every call with its scope (the task's
 * token) and keeps proposals.
 */
export class FakeKnowledgeBase extends KnowledgeBase {
  available = false;
  /** Episteme's concepts: off unless set. */
  vocabulary = false;
  /** Synaxis's meetings: off unless set. */
  meetings = false;
  readonly meetingsById = new Map<string, Meeting>();
  readonly transcriptsOf = new Map<string, MeetingTranscript[]>();
  readonly segmentsOf = new Map<string, TranscriptSegments['items']>();
  readonly concepts = new Map<string, Concept>();
  readonly items = new Map<string, KnowledgeItem>();
  results: KnowledgeSearchResults = { results: [], semantic: true };
  passagesOf = new Map<string, KnowledgePassages['items']>();
  readonly calls: { method: string; scope: KnowledgeScope; input: unknown }[] =
    [];
  readonly proposals: KnowledgeProposal[] = [];

  search(
    scope: KnowledgeScope,
    request: KnowledgeSearch,
  ): Promise<KnowledgeSearchResults> {
    this.calls.push({ method: 'search', scope, input: request });
    return Promise.resolve(this.results);
  }

  get(scope: KnowledgeScope, itemId: string): Promise<KnowledgeItem> {
    this.calls.push({ method: 'get', scope, input: itemId });
    const item = this.items.get(itemId);
    return item
      ? Promise.resolve(item)
      : Promise.reject(new KnowledgeError('Seshat answered 404'));
  }

  passages(
    scope: KnowledgeScope,
    itemId: string,
    page: { cursor?: string; limit: number },
  ): Promise<KnowledgePassages> {
    this.calls.push({ method: 'passages', scope, input: { itemId, ...page } });
    const all = this.passagesOf.get(itemId) ?? [];
    const from = page.cursor ? Number(page.cursor) : 0;
    const next = from + page.limit;
    return Promise.resolve({
      items: all.slice(from, next),
      nextCursor: next < all.length ? String(next) : null,
    });
  }

  /** The concepts whose labels are the term, as Episteme's lookup would find them. */
  glossary(
    scope: KnowledgeScope,
    limit: number,
  ): Promise<ConceptMatches['items']> {
    this.calls.push({ method: 'glossary', scope, input: limit });
    return Promise.resolve(
      [...this.concepts.values()]
        .sort((a, b) => a.prefLabel.localeCompare(b.prefLabel))
        .slice(0, limit)
        .map((concept) => ({ ...concept, match: null, appliesHere: null })),
    );
  }

  defineTerm(scope: KnowledgeScope, term: string): Promise<ConceptMatches> {
    this.calls.push({ method: 'defineTerm', scope, input: term });
    const key = term.toLowerCase();
    const items = [...this.concepts.values()]
      .filter((concept) =>
        [concept.prefLabel, ...concept.altLabels].some(
          (label) => label.toLowerCase() === key,
        ),
      )
      .map(
        ({
          resourceId,
          versionId,
          versionNumber,
          projectId,
          departmentId,
          scopes,
          prefLabel,
          altLabels,
          definition,
          broaderIds,
        }) => ({
          resourceId,
          versionId,
          versionNumber,
          projectId,
          departmentId,
          scopes,
          prefLabel,
          altLabels,
          definition,
          broaderIds,
          match: (prefLabel.toLowerCase() === key
            ? 'prefLabel'
            : 'altLabel') as 'prefLabel' | 'altLabel',
          appliesHere: true,
        }),
      );
    return Promise.resolve({ items, nextCursor: null });
  }

  concept(scope: KnowledgeScope, conceptId: string): Promise<Concept> {
    this.calls.push({ method: 'concept', scope, input: conceptId });
    const concept = this.concepts.get(conceptId);
    return concept
      ? Promise.resolve(concept)
      : Promise.reject(new KnowledgeError('Episteme answered 404'));
  }

  meeting(scope: KnowledgeScope, meetingId: string): Promise<Meeting> {
    this.calls.push({ method: 'meeting', scope, input: meetingId });
    const meeting = this.meetingsById.get(meetingId);
    return meeting
      ? Promise.resolve(meeting)
      : Promise.reject(new KnowledgeError('Synaxis answered 404'));
  }

  transcripts(
    scope: KnowledgeScope,
    meetingId: string,
  ): Promise<MeetingTranscript[]> {
    this.calls.push({ method: 'transcripts', scope, input: meetingId });
    return Promise.resolve(this.transcriptsOf.get(meetingId) ?? []);
  }

  /** Segments after an ordinal, as Synaxis pages them. */
  segments(
    scope: KnowledgeScope,
    meetingId: string,
    transcriptId: string,
    page: { after?: number; limit: number },
  ): Promise<TranscriptSegments> {
    this.calls.push({
      method: 'segments',
      scope,
      input: { meetingId, transcriptId, ...page },
    });
    const all = (this.segmentsOf.get(transcriptId) ?? []).filter(
      (segment) => segment.ordinal > (page.after ?? -1),
    );
    const items = all.slice(0, page.limit);
    return Promise.resolve({
      items,
      nextAfter:
        all.length > page.limit ? items[items.length - 1].ordinal : null,
    });
  }

  propose(
    scope: KnowledgeScope,
    proposal: KnowledgeProposal,
  ): Promise<KnowledgeItem> {
    this.calls.push({ method: 'propose', scope, input: proposal });
    this.proposals.push(proposal);
    return Promise.resolve(
      knowledgeItem({
        id: `00000000-0000-7000-8000-00000000010${this.proposals.length}`,
        title: proposal.title,
        type: proposal.type,
        status: 'proposed',
        source: { kind: 'task', taskId: null },
      }),
    );
  }
}

/**
 * Seshat as Hephaestus pins knowledge on new tasks (`TaskContextSource`):
 * the items it has, `down` for Seshat not answering, and the calls made.
 * Seshat's own answers are tested against `SeshatTaskContextSource`
 * (`libs/tasks/src/task-context.spec.ts`).
 */
export class FakeTaskContextSource extends TaskContextSource {
  readonly items = new Map<string, KnowledgeItem>();
  readonly calls: string[][] = [];
  down = false;

  add(item: Partial<KnowledgeItem> & Pick<KnowledgeItem, 'id' | 'title'>) {
    this.items.set(item.id, knowledgeItem(item));
    return item.id;
  }

  pin(
    _organizationId: string,
    _projectId: string,
    itemIds: readonly string[],
  ): Promise<PinnedKnowledge[]> {
    this.calls.push([...itemIds]);
    if (this.down) {
      return Promise.reject(
        new ServiceUnavailableException('Seshat is unavailable'),
      );
    }
    const pinned: PinnedKnowledge[] = [];
    for (const itemId of new Set(itemIds)) {
      const item = this.items.get(itemId);
      if (!item) {
        return Promise.reject(
          new TaskContextInvalidError(
            `Knowledge item ${itemId} isn't in the task's project.`,
          ),
        );
      }
      if (item.status !== 'accepted') {
        return Promise.reject(
          new TaskContextInvalidError(
            `Knowledge item ${itemId} is ${item.status}: a task pins accepted knowledge only.`,
          ),
        );
      }
      pinned.push(pinnedOf(item));
    }
    return Promise.resolve(pinned);
  }
}

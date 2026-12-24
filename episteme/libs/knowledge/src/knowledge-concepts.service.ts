import { Injectable, NotFoundException } from '@nestjs/common';

import type { ApiTypes, Page } from '@episteme/core';

import {
  appliesIn,
  canName,
  makesCycle,
  matchOf,
  normalizeLabel,
  ownerRank,
  scopesOverlap,
  type ConceptMatch,
} from './domain/index.js';
import type {
  KnowledgeResourceEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import {
  conceptCycle,
  conceptLabelTaken,
  unknownConcepts,
} from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import {
  KnowledgeStore,
  type PublishedConcept,
  type Readable,
} from './knowledge.store.js';

/** A label lookup's answer: at most this many concepts, no further page. */
const LOOKUP_LIMIT = 50;
/** How far up `broader` a cycle is looked for. */
const MAX_DEPTH = 50;

const MATCH_RANK: Record<ConceptMatch, number> = {
  prefLabel: 0,
  altLabel: 1,
  hiddenLabel: 2,
};

export interface ConceptQuery {
  label?: string;
  projectId?: string;
  departmentId?: string;
  limit?: number;
  cursor?: string;
}

/**
 * Concepts (episteme/CLAUDE.md, Concepts): the organization's vocabulary,
 * resources of type `concept`. Reading their published versions (lookup by
 * label, one with its neighbours), and the rules a concept version meets
 * before review (the concepts it names, no cycles, its label free).
 */
@Injectable()
export class KnowledgeConceptsService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly access: KnowledgeAccess,
    private readonly mapper: KnowledgeMapper,
  ) {}

  /**
   * With a label: the readable concepts it names, the ones applying in the
   * context first, then by how they matched and how specific their owner
   * is. Without: every readable concept, by preferred label.
   */
  async list(
    organizationId: string,
    query: ConceptQuery,
  ): Promise<Page<ApiTypes.ConceptSummary>> {
    const readable = this.readable();
    const context = {
      projectId: query.projectId,
      departmentId: query.departmentId,
    };
    const hasContext = Boolean(query.projectId || query.departmentId);
    const appliesHere = (concept: PublishedConcept) =>
      hasContext ? appliesIn(concept.resource, context) : null;
    if (query.label === undefined) {
      const page = await this.store.pageConcepts(organizationId, readable, {
        limit: query.limit,
        cursor: query.cursor,
      });
      return {
        items: page.items.map((concept) =>
          this.mapper.toConceptSummary(concept, null, appliesHere(concept)),
        ),
        nextCursor: page.nextCursor,
      };
    }
    const label = normalizeLabel(query.label);
    if (!label) return { items: [], nextCursor: null };
    const found = await this.store.conceptsWithLabel(
      organizationId,
      label,
      readable,
      LOOKUP_LIMIT * 4,
    );
    const ranked = found
      .map((concept) => ({
        concept,
        match: matchOf(concept.version.fields!, query.label!) ?? 'hiddenLabel',
        applies: appliesHere(concept),
      }))
      .sort(
        (a, b) =>
          Number(b.applies ?? false) - Number(a.applies ?? false) ||
          MATCH_RANK[a.match] - MATCH_RANK[b.match] ||
          ownerRank(a.concept.resource) - ownerRank(b.concept.resource) ||
          a.concept.resource.title.localeCompare(b.concept.resource.title),
      )
      .slice(0, Math.min(query.limit ?? LOOKUP_LIMIT, LOOKUP_LIMIT));
    return {
      items: ranked.map(({ concept, match, applies }) =>
        this.mapper.toConceptSummary(concept, match, applies),
      ),
      nextCursor: null,
    };
  }

  /** A published concept with its broader, narrower and related concepts, as far as the caller may read them. */
  async get(
    organizationId: string,
    resourceId: string,
  ): Promise<ApiTypes.ConceptResponse> {
    const [concept] = await this.store.publishedConcepts(organizationId, [
      resourceId,
    ]);
    if (!concept) {
      throw new NotFoundException(`Concept ${resourceId} not found`);
    }
    this.access.assertCan(concept.resource, 'read');
    const fields = concept.version.fields!;
    const neighbours = new Map(
      (
        await this.store.publishedConcepts(organizationId, [
          ...fields.broader,
          ...fields.related,
        ])
      )
        .filter(({ resource }) => this.access.can(resource, 'read'))
        .map((neighbour) => [neighbour.resource.id, neighbour]),
    );
    const refs = (ids: readonly string[]) =>
      ids.flatMap((id) => {
        const neighbour = neighbours.get(id);
        return neighbour ? [this.mapper.toConceptRef(neighbour)] : [];
      });
    const narrower = await this.store.conceptsNaming(
      organizationId,
      resourceId,
      'broader',
      this.readable(),
    );
    return this.mapper.toConceptResponse(concept, {
      broader: refs(fields.broader),
      related: refs(fields.related),
      narrower: narrower.map((child) => this.mapper.toConceptRef(child)),
    });
  }

  /**
   * Before a concept version goes to review: the concepts it names are
   * published ones its owner may name, its broader concepts don't lead
   * back to it, and no other concept of its owner applying where it does
   * has its preferred label.
   */
  async assertSubmittable(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
  ): Promise<void> {
    const fields = version.fields;
    if (resource.knowledgeType !== 'concept' || !fields) return;
    const organizationId = resource.organizationId;
    const named = [...new Set([...fields.broader, ...fields.related])];
    const found = new Map(
      (await this.store.publishedConcepts(organizationId, named)).map(
        (concept) => [concept.resource.id, concept],
      ),
    );
    const refused = named.filter((id) => {
      const concept = found.get(id);
      return !concept || !canName(resource, concept.resource);
    });
    if (refused.length > 0) throw unknownConcepts(refused);

    const broaderOf = new Map<string, readonly string[]>();
    let frontier = fields.broader;
    for (let depth = 0; frontier.length > 0 && depth < MAX_DEPTH; depth++) {
      const concepts = await this.store.publishedConcepts(
        organizationId,
        frontier,
      );
      for (const { resource: up, version: upVersion } of concepts) {
        broaderOf.set(up.id, upVersion.fields?.broader ?? []);
      }
      frontier = [
        ...new Set(
          concepts.flatMap(({ version: v }) => v.fields?.broader ?? []),
        ),
      ].filter((id) => !broaderOf.has(id) && id !== resource.id);
    }
    if (makesCycle(resource.id, fields.broader, broaderOf)) {
      throw conceptCycle();
    }

    const label = version.labels?.[0] ?? normalizeLabel(fields.prefLabel);
    const taken = (
      await this.store.conceptsLabelled(
        organizationId,
        resource,
        label,
        resource.id,
      )
    ).find((other) => scopesOverlap(resource.scopes, other.scopes));
    if (taken) throw conceptLabelTaken(fields.prefLabel, taken.id);
  }

  private readable(): Readable {
    return {
      projects: this.access.readableProjects(),
      organization: this.access.readsOrganization(),
    };
  }
}

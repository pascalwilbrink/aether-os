import { Injectable } from '@nestjs/common';

import {
  Transactional,
  ValidationProblemException,
  type ApiTypes,
} from '@episteme/core';

import {
  canName,
  conceptsFromCsv,
  conceptsFromJsonLd,
  importOrder,
  normalizeLabel,
  type ImportedConcept,
  type ImportProblem,
} from './domain/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { KnowledgeStore } from './knowledge.store.js';

/** The most concepts one import makes. */
export const MAX_IMPORTED = 200;
/** Every imported draft carries this tag, besides the request's. */
export const IMPORTED_TAG = 'imported';

/**
 * Glossaries into draft concepts (episteme/CLAUDE.md, Concepts, Lookup and
 * the API): a CSV file or SKOS in JSON-LD, each concept a draft resource of
 * type `concept` with the request's owner, scopes and stewards, reviewed
 * like any other. All drafts or none.
 */
@Injectable()
export class KnowledgeConceptImportsService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly resources: KnowledgeResourcesService,
    private readonly access: KnowledgeAccess,
  ) {}

  @Transactional()
  async import(
    organizationId: string,
    request: ApiTypes.ConceptImportRequest,
  ): Promise<ApiTypes.ConceptImportResponse> {
    const owner = {
      projectId: request.projectId ?? null,
      departmentId: request.departmentId ?? null,
    };
    // Refused before the file is read; each draft is checked again when made.
    this.access.assertCan(owner, 'draft');
    const parsed =
      request.format === 'csv'
        ? conceptsFromCsv(request.content)
        : conceptsFromJsonLd(request.content);
    const skipped: ImportProblem[] = [...parsed.problems];

    // Each label once, and none a published concept of the owner has.
    const published = await this.store.conceptsLabelledAny(
      organizationId,
      owner,
      parsed.concepts.map((concept) => normalizeLabel(concept.prefLabel)),
    );
    const seen = new Set<string>();
    const kept: ImportedConcept[] = [];
    for (const concept of parsed.concepts) {
      const label = normalizeLabel(concept.prefLabel);
      if (seen.has(label)) {
        skipped.push({
          source: concept.source,
          detail: `${concept.prefLabel} is in the file twice.`,
        });
      } else if (published.has(label)) {
        skipped.push({
          source: concept.source,
          detail: `A published concept is already called ${concept.prefLabel}.`,
        });
      } else {
        seen.add(label);
        kept.push(concept);
      }
    }
    if (kept.length > MAX_IMPORTED) {
      throw invalid(
        `An import makes at most ${MAX_IMPORTED} concepts; this one has ${kept.length}.`,
      );
    }
    if (kept.length === 0) {
      throw invalid(
        skipped.length > 0
          ? `Nothing in it can be imported: ${skipped
              .map((p) => `${p.source}: ${p.detail}`)
              .slice(0, 5)
              .join(' ')}`
          : 'Nothing in it can be imported.',
      );
    }

    // CSV names broader concepts by label, JSON-LD by the import's `@id`s.
    const keyOf = (concept: ImportedConcept) =>
      request.format === 'csv'
        ? normalizeLabel(concept.prefLabel)
        : concept.source;
    const broaderKey = (name: string) =>
      request.format === 'csv' ? normalizeLabel(name) : name;
    const { ordered, problems } = importOrder(kept, keyOf, broaderKey);
    skipped.push(...problems);

    const existing = await this.nameableByLabel(
      organizationId,
      owner,
      request.format === 'csv'
        ? ordered.flatMap((concept) => concept.broader.map(normalizeLabel))
        : [],
    );
    const made = new Map<string, string>();
    const created: ApiTypes.ConceptImportResponse['created'] = [];
    for (const concept of ordered) {
      const broader: string[] = [];
      const unresolved: string[] = [];
      for (const name of concept.broader) {
        const id =
          made.get(broaderKey(name)) ??
          (request.format === 'csv'
            ? existing.get(normalizeLabel(name))
            : undefined);
        if (id) broader.push(id);
        else unresolved.push(name);
      }
      const resource = await this.resources.create(organizationId, {
        knowledgeType: 'concept',
        title: concept.prefLabel,
        content: '',
        projectId: owner.projectId,
        departmentId: owner.departmentId,
        scopes: request.scopes,
        stewards: request.stewards,
        tags: [...new Set([...(request.tags ?? []), IMPORTED_TAG])],
        changeSummary: `Imported (${concept.source})`,
        fields: {
          prefLabel: concept.prefLabel,
          altLabels: concept.altLabels,
          hiddenLabels: concept.hiddenLabels,
          definition: concept.definition.slice(0, 1000),
          examples: concept.examples.slice(0, 10).map((example) => ({
            text: example.text.slice(0, 500),
            counterexample: example.counterexample,
          })),
          broader: broader.slice(0, 10),
          related: [],
          exactMatch: concept.exactMatch.filter(isIri).slice(0, 10),
          closeMatch: concept.closeMatch.filter(isIri).slice(0, 10),
          schemaRef: null,
        },
      });
      made.set(keyOf(concept), resource.id);
      created.push({
        resourceId: resource.id,
        prefLabel: concept.prefLabel,
        source: concept.source,
        ...(unresolved.length > 0 ? { unresolved } : {}),
      });
    }
    return { created, skipped };
  }

  /** Published concepts the owner may name, by their preferred label (normalized). */
  private async nameableByLabel(
    organizationId: string,
    owner: { projectId: string | null; departmentId: string | null },
    labels: string[],
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const label of new Set(labels)) {
      const concepts = await this.store.conceptsWithLabel(
        organizationId,
        label,
        {
          projects: 'all',
          organization: true,
          audience: 'all',
          governedProjects: [],
        },
        20,
      );
      const nameable = concepts.find(
        ({ resource, version }) =>
          version.labels?.[0] === label && canName(owner, resource),
      );
      if (nameable) found.set(label, nameable.resource.id);
    }
    return found;
  }
}

const isIri = (value: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(value) && value.length <= 500;

const invalid = (detail: string) =>
  new ValidationProblemException([
    { pointer: '/content', parameter: null, code: 'INVALID', detail },
  ]);

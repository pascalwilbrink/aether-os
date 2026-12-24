import { ValidationProblemException, type ApiTypes } from '@episteme/core';

import {
  conceptFieldProblems,
  hasFields,
  lookupLabels,
  normalizeConceptFields,
  type ConceptFields,
} from './domain/index.js';

/** What a version stores for its fields: the fields, and their labels for lookup. */
export interface StoredFields {
  fields: ConceptFields | null;
  labels: string[] | null;
}

export const NO_FIELDS: StoredFields = { fields: null, labels: null };

/**
 * A version's fields for its resource's type, normalized: required for a
 * type that has them (a concept), refused for any other (400, pointing at
 * `fields`).
 */
export function storedFields(
  resourceId: string,
  knowledgeType: ApiTypes.KnowledgeType,
  fields: ApiTypes.VersionFields | undefined,
): StoredFields {
  if (!hasFields(knowledgeType)) {
    if (fields) {
      throw invalid('INVALID', '/fields', `A ${knowledgeType} has no fields.`);
    }
    return NO_FIELDS;
  }
  if (!fields) {
    throw invalid(
      'REQUIRED',
      '/fields',
      `A ${knowledgeType} needs its fields (a preferred label and a definition).`,
    );
  }
  const normalized = normalizeConceptFields(fields);
  const problems = conceptFieldProblems(resourceId, normalized);
  if (problems.length > 0) {
    throw new ValidationProblemException(
      problems.map((problem) => ({
        pointer: problem.pointer,
        parameter: null,
        code: 'INVALID',
        detail: problem.detail,
      })),
    );
  }
  return { fields: normalized, labels: lookupLabels(normalized) };
}

function invalid(
  code: 'REQUIRED' | 'INVALID',
  pointer: string,
  detail: string,
) {
  return new ValidationProblemException([
    { pointer, parameter: null, code, detail },
  ]);
}

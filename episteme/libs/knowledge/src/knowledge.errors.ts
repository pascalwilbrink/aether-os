import { DomainError, type ApiTypes } from '@episteme/core';

type Code = ApiTypes.DomainErrorCode;

/** A business rule of Episteme's (409, with its code). */
export class KnowledgeError extends DomainError {
  constructor(message: string, code: Code) {
    super(message, code);
  }
}

export const invalidTransition = (what: string, state: string) =>
  new KnowledgeError(
    `${what} isn't possible while it's ${state}.`,
    'INVALID_TRANSITION',
  );

export const draftExists = () =>
  new KnowledgeError(
    'The resource already has a version in draft or in review: edit or decide that one.',
    'DRAFT_EXISTS',
  );

export const notADraft = () =>
  new KnowledgeError('Only a draft can be edited.', 'NOT_A_DRAFT');

export const notInReview = () =>
  new KnowledgeError('The version has no open review.', 'NOT_IN_REVIEW');

export const notApproved = () =>
  new KnowledgeError(
    'Only an approved version can be published.',
    'NOT_APPROVED',
  );

export const resourceArchived = () =>
  new KnowledgeError(
    'The resource is archived and can no longer change.',
    'RESOURCE_ARCHIVED',
  );

export const resourcePublished = () =>
  new KnowledgeError(
    'The resource was published, so it is kept: archive it instead.',
    'RESOURCE_PUBLISHED',
  );

export const ownerRequired = () =>
  new KnowledgeError('A resource needs at least one owner.', 'OWNER_REQUIRED');

export const unknownPersons = (ids: readonly string[]) =>
  new KnowledgeError(
    `Not active persons of the organization: ${ids.join(', ')}.`,
    'UNKNOWN_PERSON',
  );

export const unknownVersion = (id: string) =>
  new KnowledgeError(
    `Version ${id} isn't a version of this resource.`,
    'UNKNOWN_VERSION',
  );

export const unknownConcepts = (ids: readonly string[]) =>
  new KnowledgeError(
    `Not published concepts this one may name: ${ids.join(', ')}.`,
    'UNKNOWN_CONCEPT',
  );

export const conceptCycle = () =>
  new KnowledgeError(
    'Its broader concepts lead back to it: a concept is never broader than itself.',
    'CONCEPT_CYCLE',
  );

export const conceptLabelTaken = (label: string, resourceId: string) =>
  new KnowledgeError(
    `Concept ${resourceId} of the same owner, applying where this one does, is already "${label}".`,
    'CONCEPT_LABEL_TAKEN',
  );

export const conceptInUse = (ids: readonly string[]) =>
  new KnowledgeError(
    `Published concepts name it as broader (${ids.join(', ')}): their next versions have to drop it first.`,
    'CONCEPT_IN_USE',
  );

export const unknownResource = (id: string) =>
  new KnowledgeError(
    `Resource ${id} isn't one this resource can be linked to or superseded by.`,
    'UNKNOWN_RESOURCE',
  );

export const relationshipExists = () =>
  new KnowledgeError(
    'The resource already has this link.',
    'RELATIONSHIP_EXISTS',
  );

export const relationshipCycle = (type: string) =>
  new KnowledgeError(
    `The other resource already leads back to this one through ${type} links.`,
    'RELATIONSHIP_CYCLE',
  );

export const attachmentsPending = () =>
  new KnowledgeError(
    'Complete or remove the attachments still being uploaded before submitting.',
    'ATTACHMENTS_PENDING',
  );

export const tooManyAttachments = (max: number) =>
  new KnowledgeError(
    `A version has at most ${max} attachments.`,
    'TOO_MANY_ATTACHMENTS',
  );

export const attachmentNotReady = () =>
  new KnowledgeError(
    "The attachment's upload hasn't been completed.",
    'NOT_READY',
  );

export const uploadIncomplete = () =>
  new KnowledgeError(
    "The file hasn't been uploaded yet, or isn't what was declared.",
    'UPLOAD_INCOMPLETE',
  );

import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  ConceptLookupMissEntity,
  KnowledgeAttachmentEntity,
  KnowledgeAuditEntity,
  KnowledgeFileDeletionEntity,
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeVersionEntity,
} from '../../libs/knowledge/src/entities/index.js';
import { PersonEntity } from '../../libs/persons/src/person.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  KnowledgeResourceEntity,
  KnowledgeVersionEntity,
  KnowledgeReviewEntity,
  KnowledgeAuditEntity,
  ConceptLookupMissEntity,
  KnowledgeRelationshipEntity,
  KnowledgeAttachmentEntity,
  KnowledgeFileDeletionEntity,
  PersonEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

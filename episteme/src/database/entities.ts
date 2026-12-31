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
  KnowledgeCategoryEntity,
  KnowledgeFileDeletionEntity,
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeReviewRulesEntity,
  KnowledgeTypeSchemaEntity,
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
  KnowledgeCategoryEntity,
  KnowledgeTypeSchemaEntity,
  KnowledgeReviewRulesEntity,
  PersonEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

import { Check, Column, Entity, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import type { Actor } from './knowledge-resource.entity.js';

/**
 * How one knowledge type is reviewed in one organization (episteme/CLAUDE.md,
 * Review and approval): approvals needed, whether the author may approve,
 * whether agents may draft it. Without a row, the defaults apply.
 */
@Entity({ name: 'knowledge_review_rules' })
@Unique('uq_knowledge_review_rules_type', ['organizationId', 'knowledgeType'])
@Check(
  'ck_knowledge_review_rules_approvals',
  'approvals_required BETWEEN 0 AND 3',
)
export class KnowledgeReviewRulesEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  knowledgeType: ApiTypes.KnowledgeType;

  @Column({ type: 'integer' })
  approvalsRequired: number;

  @Column({ type: 'boolean' })
  authorMayApprove: boolean;

  @Column({ type: 'boolean' })
  agentsMayDraft: boolean;

  @Column({ type: 'jsonb' })
  updatedBy: Actor;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer' })
  version: number;
}

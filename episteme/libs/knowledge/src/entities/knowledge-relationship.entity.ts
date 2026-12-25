import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import type { Actor } from './knowledge-resource.entity.js';

/**
 * A typed, directed link between two resources of one organization
 * (episteme/CLAUDE.md, ResourceRelationship). `supersedes` is written by
 * superseding only. Removed with either resource when it is deleted.
 */
@Entity({ name: 'knowledge_relationships' })
@Check(
  'ck_knowledge_relationships_type',
  `type IN ('related_to', 'depends_on', 'supersedes', 'implements', 'describes', 'references', 'part_of', 'derived_from')`,
)
@Check(
  'ck_knowledge_relationships_not_self',
  'from_resource_id <> to_resource_id',
)
@Index(
  'uq_knowledge_relationships_link',
  ['fromResourceId', 'toResourceId', 'type'],
  { unique: true },
)
// Links to a resource: incoming lists and the dependents' walk.
@Index('ix_knowledge_relationships_to_resource_id', ['toResourceId'])
export class KnowledgeRelationshipEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  fromResourceId: string;

  @Column({ type: 'uuid' })
  toResourceId: string;

  /** One of the target's versions, for a link to that exact content. */
  @Column({ type: 'uuid', nullable: true })
  toVersionId: string | null;

  @Column({ type: 'text' })
  type: ApiTypes.KnowledgeRelationshipType;

  @Column({ type: 'jsonb' })
  createdBy: Actor;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

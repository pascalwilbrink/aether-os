import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import type { MetadataField } from '../domain/index.js';
import type { Actor } from './knowledge-resource.entity.js';

/**
 * A knowledge type's metadata schema in one organization: the fields its
 * resources carry in `metadata` (episteme/CLAUDE.md, Classification).
 */
@Entity({ name: 'knowledge_type_schemas' })
@Unique('uq_knowledge_type_schemas_type', ['organizationId', 'knowledgeType'])
export class KnowledgeTypeSchemaEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  knowledgeType: ApiTypes.KnowledgeType;

  @Column({ type: 'jsonb' })
  fields: MetadataField[];

  @Column({ type: 'jsonb' })
  updatedBy: Actor;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer' })
  version: number;
}

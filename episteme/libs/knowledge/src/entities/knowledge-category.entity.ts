import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A category of the organization's taxonomy (episteme/CLAUDE.md,
 * Classification): a top-level one, or a child of one (two levels).
 * Names are unique among siblings, ignoring case.
 */
@Entity({ name: 'knowledge_categories' })
@Index('ix_knowledge_categories_organization_parent', [
  'organizationId',
  'parentId',
])
// Unique among siblings, ignoring case (made by the migration: an expression index).
@Index('ux_knowledge_categories_sibling_name', { synchronize: false })
export class KnowledgeCategoryEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer' })
  version: number;
}

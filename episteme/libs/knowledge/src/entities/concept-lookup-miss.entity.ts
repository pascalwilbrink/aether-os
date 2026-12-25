import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A term agents looked up that matched no concept (episteme/CLAUDE.md,
 * Concepts: the vocabulary's to-do list), counted per organization,
 * normalized label and project (none outside one). Written by lookups
 * with a task's or session's token; read by Atlas's Vocabulary page.
 */
@Entity({ name: 'concept_lookup_misses' })
// The most asked first.
@Index('ix_concept_lookup_misses_count', ['organizationId', 'count'])
export class ConceptLookupMissEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /**
   * Normalized, as lookup compares labels. One row per organization, label
   * and project, a missing project counted as one: the unique index
   * `(organization_id, label, project_id) NULLS NOT DISTINCT` is made by the
   * migration `ConceptLookupMisses`, which TypeORM can't declare.
   */
  @Index('ux_concept_lookup_misses_label', { synchronize: false })
  @Column({ type: 'text' })
  label: string;

  /** The term as last asked. */
  @Column({ type: 'text' })
  term: string;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'integer' })
  count: number;

  @Column({ type: 'timestamptz' })
  firstSeenAt: Date;

  @Column({ type: 'timestamptz' })
  lastSeenAt: Date;
}

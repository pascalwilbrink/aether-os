import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import type {
  Metadata,
  ResourceAccess,
  ResourceStatus,
  Scope,
  Steward,
} from '../domain/index.js';

export type Actor = ApiTypes.Actor;

/**
 * A knowledge resource (episteme/CLAUDE.md, KnowledgeResource): the stable
 * identity of a piece of the organization's knowledge. Its scopes and
 * stewards are kept with it (`jsonb`, indexed for the list's filters); its
 * content lives in its versions.
 */
@Entity({ name: 'knowledge_resources' })
@Check(
  'ck_knowledge_resources_status',
  `status IN ('draft', 'active', 'under_review', 'expired', 'superseded', 'archived')`,
)
// A project's or a department's, never both.
@Check(
  'ck_knowledge_resources_owner',
  'project_id IS NULL OR department_id IS NULL',
)
// The poller's work: reviews coming due, resources expiring.
@Index('ix_knowledge_resources_review_due_at', ['reviewDueAt'], {
  where: `status = 'active' AND review_due_at IS NOT NULL`,
})
@Index('ix_knowledge_resources_expires_at', ['expiresAt'], {
  where: `status IN ('active', 'under_review') AND expires_at IS NOT NULL`,
})
// The organization's resources, most recently updated first.
@Index('ix_knowledge_resources_organization_updated_at_id', [
  'organizationId',
  'updatedAt',
  'id',
])
export class KnowledgeResourceEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The project that owns it, if one does (never changed). */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** The department that owns it, if one does (never changed). */
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ type: 'text' })
  knowledgeType: ApiTypes.KnowledgeType;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', array: true })
  tags: string[];

  /** Its category in the organization's taxonomy, if any. */
  @Index('ix_knowledge_resources_category_id', {
    where: 'category_id IS NOT NULL',
  })
  @Column({ type: 'uuid', nullable: true })
  categoryId: string | null;

  /** Values for its type's metadata fields (`knowledge_type_schemas`). */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  metadata: Metadata;

  @Column({ type: 'text' })
  status: ResourceStatus;

  /** Departments, teams and projects of Polis; empty for the whole organization. */
  @Index('ix_knowledge_resources_scopes', { synchronize: false })
  @Column({ type: 'jsonb' })
  scopes: Scope[];

  /** Persons of Polis in their roles; at least one owner. */
  @Index('ix_knowledge_resources_stewards', { synchronize: false })
  @Column({ type: 'jsonb' })
  stewards: Steward[];

  /** Who may read it (`domain/access.ts`). */
  @Column({ type: 'jsonb' })
  access: ResourceAccess;

  /** Whether `access` restricts it, kept apart for the lists' filter. */
  @Column({ type: 'boolean', default: false })
  restricted: boolean;

  /** The keys a restricted resource is open to (`audienceOf`: its list and its stewards); empty otherwise. */
  @Index('ix_knowledge_resources_audience', { synchronize: false })
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  audience: string[];

  @Column({ type: 'uuid', nullable: true })
  publishedVersionId: string | null;

  /** The version in `draft` or `in_review`, if any. */
  @Column({ type: 'uuid', nullable: true })
  openVersionId: string | null;

  @Column({ type: 'integer' })
  latestVersionNumber: number;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date | null;

  /** Days between reviews; null for no schedule. */
  @Column({ type: 'integer', nullable: true })
  reviewIntervalDays: number | null;

  /** When the next review is due: the interval after the last publication or confirmation. */
  @Column({ type: 'timestamptz', nullable: true })
  reviewDueAt: Date | null;

  /** When a version was last published or a person last confirmed it. */
  @Column({ type: 'timestamptz', nullable: true })
  lastReviewedAt: Date | null;

  /** When it stops being authoritative; null for never. */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  /** The resource that replaced it, once `superseded`. */
  @Column({ type: 'uuid', nullable: true })
  supersededBy: string | null;

  @Column({ type: 'jsonb' })
  createdBy: Actor;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** Grows with every change to the resource or its versions; `If-Match` and events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;
}

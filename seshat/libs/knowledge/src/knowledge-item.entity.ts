import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@seshat/core';

import type { KnowledgeItemStatus } from './knowledge-transitions.js';

export type KnowledgeItemType = ApiTypes.KnowledgeItemType;
export type IndexingStatus = ApiTypes.DocumentIndexing['status'];

/**
 * A knowledge item of a project (../../../../docs/knowledge.md): its
 * current version (the history is in `knowledge_item_versions`), its
 * lifecycle, where it came from, and for a document the file and how far
 * indexing got.
 */
@Entity({ name: 'knowledge_items' })
@Check(
  'ck_knowledge_items_type',
  `type IN ('document', 'decision', 'fact', 'convention', 'architecture', 'lesson')`,
)
@Check(
  'ck_knowledge_items_status',
  `status IN ('proposed', 'accepted', 'rejected', 'superseded', 'retired')`,
)
@Check(
  'ck_knowledge_items_source_kind',
  `source_kind IN ('person', 'task', 'session', 'repository', 'episteme')`,
)
// One current item per Episteme resource (a retired one stays, and a
// resource published again after it's archived gets a new item).
@Index('uq_knowledge_items_episteme_resource', ['epistemeResourceId'], {
  unique: true,
  where: `episteme_resource_id IS NOT NULL AND status <> 'retired'`,
})
// One current document per file of an indexed repository (a retired one
// stays, and a file added back is a new item).
@Index(
  'uq_knowledge_items_repository_path',
  ['repositoryLinkId', 'repositoryPath'],
  {
    unique: true,
    where: `repository_link_id IS NOT NULL AND status <> 'retired'`,
  },
)
@Check(
  'ck_knowledge_items_indexing_status',
  `indexing_status IS NULL OR indexing_status IN ('pending', 'indexed', 'failed', 'unsupported')`,
)
// Keyset pagination within a project: newest first, tie-broken by ID.
@Index('ix_knowledge_items_project_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
// A project's view (its items and its department's), or a department's, newest first.
@Index('ix_knowledge_items_scope_created_at_id', ['scopeId', 'createdAt', 'id'])
// A project's or a department's, never both; neither is the
// organization's, which only Episteme's items are for now.
@Check(
  'ck_knowledge_items_owner',
  `(project_id IS NULL OR department_id IS NULL) AND (source_kind = 'episteme' OR project_id IS NOT NULL OR department_id IS NOT NULL)`,
)
@Check(
  'ck_knowledge_items_embedding_status',
  `embedding_status IS NULL OR embedding_status IN ('pending', 'embedded')`,
)
// The embedder's queue: items whose passages wait for vectors.
@Index('ix_knowledge_items_embedding', ['embeddingStatus', 'nextEmbedAt'], {
  where: `embedding_status = 'pending'`,
})
// The indexer's queue: documents waiting to be read.
@Index('ix_knowledge_items_indexing', ['indexingStatus', 'nextIndexAt'], {
  where: `indexing_status = 'pending'`,
})
export class KnowledgeItemEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The project it belongs to; null for a department's or the organization's item. */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** The department it belongs to, seen by every project in it; null for a project's or the organization's item. */
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  /**
   * Its project or department, whichever it has, else its organization
   * (kept by Postgres): a project's view of its items, its department's and
   * the organization's is one `IN` filter.
   */
  @Column({
    type: 'uuid',
    generatedType: 'STORED',
    asExpression: 'COALESCE(project_id, department_id, organization_id)',
    insert: false,
    update: false,
  })
  scopeId?: string;

  @Column({ type: 'text' })
  type: KnowledgeItemType;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'text' })
  status: KnowledgeItemStatus;

  /** The content version (text, or a document's file); grows with each edit. */
  @Column({ type: 'integer' })
  version: number;

  /** Grows with every change: its events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  revision: number;

  @Column({ type: 'jsonb' })
  tags: string[];

  @Column({ type: 'jsonb' })
  references: ApiTypes.KnowledgeReference[];

  /** A decision's rationale (Markdown); null for anything else. */
  @Column({ type: 'text', nullable: true })
  rationale: string | null;

  /** What a decision considered instead; empty for anything else. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  alternatives: ApiTypes.DecisionAlternative[];

  @Column({ type: 'text' })
  sourceKind: 'person' | 'task' | 'session' | 'repository' | 'episteme';

  @Column({ type: 'uuid', nullable: true })
  sourceTaskId: string | null;

  /** The session an agent proposed it in (`source.kind: session`). */
  @Column({ type: 'uuid', nullable: true })
  sourceSessionId: string | null;

  /** The agent that proposed it in that session. */
  @Column({ type: 'uuid', nullable: true })
  sourceAgentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  supersedes: string | null;

  @Column({ type: 'uuid', nullable: true })
  supersededBy: string | null;

  @Column({ type: 'date', nullable: true })
  reviewBy: string | null;

  // ---- documents only ----
  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @Column({ type: 'text', nullable: true })
  fileName: string | null;

  @Column({ type: 'text', nullable: true })
  contentType: string | null;

  @Column({
    type: 'bigint',
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value === null ? null : Number(value)),
    },
  })
  sizeBytes: number | null;

  @Column({ type: 'text', nullable: true })
  sha256: string | null;

  // ---- repository documents only (source `repository`) ----

  /** The repository link in Proxenos (`knowledge_repositories`). */
  @Column({ type: 'uuid', nullable: true })
  repositoryLinkId: string | null;

  @Column({ type: 'text', nullable: true })
  repositoryFullName: string | null;

  @Column({ type: 'text', nullable: true })
  repositoryPath: string | null;

  /** The default branch's commit this version was read at. */
  @Column({ type: 'text', nullable: true })
  repositoryCommit: string | null;

  /** Git's blob SHA of this version's content: unchanged files keep it. */
  @Column({ type: 'text', nullable: true })
  repositoryBlobSha: string | null;

  @Column({ type: 'text', nullable: true })
  repositoryUrl: string | null;

  // ---- Episteme's knowledge only (source `episteme`) ----

  /** The resource in Episteme whose published version this item holds. */
  @Column({ type: 'uuid', nullable: true })
  epistemeResourceId: string | null;

  /** Its published version this item's current version holds. */
  @Column({ type: 'uuid', nullable: true })
  epistemeVersionId: string | null;

  @Column({ type: 'integer', nullable: true })
  epistemeVersionNumber: number | null;

  /** Episteme's `KnowledgeType` (policy, procedure, runbook, …). */
  @Column({ type: 'text', nullable: true })
  epistemeKnowledgeType: string | null;

  /**
   * Its access is restricted in Episteme: returned only to whoever Episteme
   * says may read it (`EpistemeRestrictions`).
   */
  @Column({ type: 'boolean', default: false })
  epistemeRestricted: boolean;

  /** The resource's `version` last read: an older read changes nothing. */
  @Column({ type: 'integer', nullable: true })
  epistemeResourceVersion: number | null;

  @Column({ type: 'text', nullable: true })
  indexingStatus: IndexingStatus | null;

  @Column({ type: 'text', nullable: true })
  indexingError: string | null;

  @Column({ type: 'integer', default: 0 })
  chunkCount: number;

  @Column({ type: 'integer', default: 0 })
  indexingAttempts: number;

  @Column({ type: 'timestamptz', nullable: true })
  nextIndexAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  indexedAt: Date | null;

  // ---- embeddings (vectors of its passages, through Pylon) ----

  /** `pending` once its passages change, `embedded` once they all have vectors; null before it has passages. */
  @Column({ type: 'text', nullable: true })
  embeddingStatus: 'pending' | 'embedded' | null;

  /** The model its vectors came from (`<provider>/<model>`). */
  @Column({ type: 'text', nullable: true })
  embeddingModel: string | null;

  @Column({ type: 'integer', default: 0 })
  embeddingAttempts: number;

  /** When the embedder may take it (again): a lease, or a failure's backoff. */
  @Column({ type: 'timestamptz', nullable: true })
  nextEmbedAt: Date | null;

  /** Why the last try failed. */
  @Column({ type: 'text', nullable: true })
  embeddingError: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  embeddedAt: Date | null;
  // ------------------------

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'text' })
  updatedBy: string;

  @Column({ type: 'text', nullable: true })
  acceptedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  acceptedAt: Date | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}

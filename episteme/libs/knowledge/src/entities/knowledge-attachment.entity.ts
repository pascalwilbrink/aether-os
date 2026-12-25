import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { Actor } from './knowledge-resource.entity.js';

export type AttachmentStatus = 'pending' | 'ready';

/**
 * A file attached to a version (episteme/CLAUDE.md, Content): kept in
 * Loculus as one of the organization's files (`fileId`). A new draft copies
 * the rows of the version it's based on, sharing their files; a file is
 * deleted from Loculus once no row refers to it.
 */
@Entity({ name: 'knowledge_attachments' })
@Check('ck_knowledge_attachments_status', `status IN ('pending', 'ready')`)
@Index('ix_knowledge_attachments_version_id', ['versionId', 'createdAt'])
@Index('ix_knowledge_attachments_file_id', ['fileId'])
export class KnowledgeAttachmentEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  resourceId: string;

  @Column({ type: 'uuid' })
  versionId: string;

  /** Loculus's file. */
  @Column({ type: 'uuid' })
  fileId: string;

  @Column({ type: 'text' })
  fileName: string;

  @Column({ type: 'text' })
  contentType: string;

  @Column({ type: 'integer' })
  sizeBytes: number;

  @Column({ type: 'char', length: 64 })
  sha256: string;

  @Column({ type: 'text' })
  status: AttachmentStatus;

  @Column({ type: 'jsonb' })
  createdBy: Actor;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

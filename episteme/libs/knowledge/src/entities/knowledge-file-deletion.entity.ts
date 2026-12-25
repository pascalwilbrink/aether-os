import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A Loculus file no attachment refers to any more, waiting to be deleted
 * there (`KnowledgeFileSweeper`): written in the transaction that dropped
 * its last attachment, so Loculus is never called inside one.
 */
@Entity({ name: 'knowledge_file_deletions' })
@Index('ix_knowledge_file_deletions_next_attempt_at', ['nextAttemptAt'])
export class KnowledgeFileDeletionEntity {
  @PrimaryColumn({ type: 'uuid' })
  fileId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({ type: 'integer' })
  attempts: number;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Column({ type: 'timestamptz' })
  nextAttemptAt: Date;
}

import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

export type KnowledgeSource = 'seshat' | 'episteme';
export type KnowledgeUseKind = 'found' | 'read';

/**
 * A piece of knowledge an execution's tools returned (../../../../docs/knowledge.md,
 * Search): a project knowledge item or a concept, once per execution, source,
 * item and version. `read` wins over `found` once the agent opens it.
 */
@Entity({ name: 'execution_knowledge' })
@Check('ck_execution_knowledge_source', `source IN ('seshat', 'episteme')`)
@Check('ck_execution_knowledge_use', `use IN ('found', 'read')`)
@Index(
  'uq_execution_knowledge_use',
  ['executionId', 'source', 'refId', 'version'],
  {
    unique: true,
  },
)
@Index('ix_execution_knowledge_task_id_first_used_at', [
  'taskId',
  'firstUsedAt',
])
export class ExecutionKnowledgeEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  taskId: string;

  @Column({ type: 'uuid' })
  executionId: string;

  @Column({ type: 'text' })
  source: KnowledgeSource;

  @Column({ type: 'uuid' })
  refId: string;

  /** 0 when the tool didn't say (unique indexes don't compare nulls). */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text', nullable: true })
  kind: string | null;

  @Column({ type: 'text', nullable: true })
  title: string | null;

  @Column({ type: 'text' })
  use: KnowledgeUseKind;

  @Column({ type: 'integer' })
  uses: number;

  @Column({ type: 'timestamptz' })
  firstUsedAt: Date;

  @Column({ type: 'timestamptz' })
  lastUsedAt: Date;
}

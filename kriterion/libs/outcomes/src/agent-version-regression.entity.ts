import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

/** A measure a regression is detected on (docs/outcomes.md). */
export type RegressionMeasure = 'successRate' | 'firstRoundPassRate';

/**
 * An agent version doing clearly worse than the one before it on a measure,
 * from real tasks' outcomes: kept once per version and measure (the unique
 * index makes detecting it twice, on any instance, a no-op), announced as
 * `agent-version.regression-detected`.
 */
@Entity('agent_version_regressions')
@Index(
  'uq_agent_version_regressions_version_measure',
  ['agentVersionId', 'measure'],
  {
    unique: true,
  },
)
@Index('ix_agent_version_regressions_org_agent', ['organizationId', 'agentId'])
export class AgentVersionRegressionEntity {
  @PrimaryColumn('uuid', {
    primaryKeyConstraintName: 'PK_agent_version_regressions',
  })
  id!: string;

  @Column('uuid', { name: 'organization_id' })
  organizationId!: string;

  @Column('uuid', { name: 'agent_id' })
  agentId!: string;

  @Column('uuid', { name: 'agent_version_id' })
  agentVersionId!: string;

  @Column('uuid', { name: 'previous_agent_version_id' })
  previousAgentVersionId!: string;

  @Column('text')
  measure!: RegressionMeasure;

  @Column('integer')
  hits!: number;

  @Column('integer')
  count!: number;

  @Column('integer', { name: 'previous_hits' })
  previousHits!: number;

  @Column('integer', { name: 'previous_count' })
  previousCount!: number;

  @Column('boolean', { name: 'same_templates' })
  sameTemplates!: boolean;

  @CreateDateColumn({ name: 'detected_at', type: 'timestamptz' })
  detectedAt!: Date;
}

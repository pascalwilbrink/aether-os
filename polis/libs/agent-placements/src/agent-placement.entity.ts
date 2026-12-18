import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** What an agent is there for, and the person answering for it. */
export interface AgentResponsibility {
  description: string;
  ownerPersonId: string | null;
}

/**
 * Where an agent (Agora's, by ID) sits in an organization: its department,
 * its teams and its responsibilities. The organization is part of the key,
 * since Polis doesn't check whose agent it is. It grants nothing.
 */
@Entity({ name: 'agent_placements' })
@Index('ix_agent_placements_organization_id_department_id', [
  'organizationId',
  'departmentId',
])
export class AgentPlacementEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_agent_placements',
  })
  organizationId: string;

  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_agent_placements',
  })
  agentId: string;

  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  /** Sorted, each once. */
  @Column({ type: 'uuid', array: true })
  teamIds: string[];

  @Column({ type: 'jsonb' })
  responsibilities: AgentResponsibility[];

  /** Null until it's first placed. */
  @Column({ type: 'timestamptz', nullable: true })
  updatedAt: Date | null;

  /** Incremented on every change (0: never placed); the `aggregateVersion` of its events. */
  @Column({ type: 'integer' })
  version: number;
}

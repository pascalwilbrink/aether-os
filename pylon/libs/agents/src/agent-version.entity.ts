import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * An Agora agent version Pylon has seen published (from
 * `agent-version.published`): only what model policy needs, its pin.
 */
@Entity({ name: 'agent_versions' })
export class AgentVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  agentId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** The agent-scoped policy set version (Themis) it pins; null for none. */
  @Column({ type: 'uuid', nullable: true })
  policySetVersionId: string | null;

  @Column({ type: 'timestamptz' })
  publishedAt: Date;
}

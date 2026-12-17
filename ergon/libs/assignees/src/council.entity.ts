import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A council of an organization, as Agora announces it (`council.created`,
 * `council.archived`): the councils work can be assigned to. Agora owns
 * them; this copy is guarded by Agora's `version`.
 */
@Entity({ name: 'councils' })
@Check('ck_councils_status', `status IN ('active', 'archived')`)
@Index('ix_councils_organization_id', ['organizationId'])
export class CouncilEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** Empty when the archiving arrived before the creation. */
  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  status: 'active' | 'archived';

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'timestamptz' })
  receivedAt: Date;
}

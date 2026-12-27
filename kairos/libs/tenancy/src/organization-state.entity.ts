import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Kairos's copy of an organization's status in Polis, from Polis's events:
 * only organizations that were ever suspended or asked to be deleted have
 * one. Automations of an organization that isn't `active` fire nothing.
 */
@Entity({ name: 'organization_states' })
@Check(
  'ck_organization_states_status',
  `status IN ('active', 'suspended', 'deleting')`,
)
export class OrganizationStateEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'text' })
  status: 'active' | 'suspended' | 'deleting';

  /** Polis's version of the organization; older events are ignored. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'timestamptz' })
  syncedAt: Date;
}

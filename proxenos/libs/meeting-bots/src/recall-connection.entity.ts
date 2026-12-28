import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * An organization's Recall.ai connection. The key and the webhook secret
 * are in OpenBao (`recallSecretPath`), never here.
 */
@Entity({ name: 'recall_connections' })
export class RecallConnectionEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  region: string;

  /** The key's last four characters. */
  @Column({ type: 'text' })
  keyHint: string;

  @Column({ type: 'text' })
  connectedBy: string;

  @Column({ type: 'timestamptz' })
  connectedAt: Date;

  @Column({ type: 'integer' })
  version: number;
}

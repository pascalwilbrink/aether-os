import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A Recall.ai webhook delivery handled once (Svix's message ID). */
@Entity({ name: 'recall_deliveries' })
export class RecallDeliveryEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId: string;

  @PrimaryColumn({ type: 'text' })
  deliveryId: string;

  @Column({ type: 'text' })
  event: string;

  @Column({ type: 'timestamptz' })
  receivedAt: Date;
}

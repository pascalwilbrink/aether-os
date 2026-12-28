import { Column, Entity, PrimaryColumn } from 'typeorm';

import type { Retention } from '../domain/index.js';

/** An organization's meeting settings (docs/synaxis.md); none until changed. */
@Entity({ name: 'meeting_settings' })
export class MeetingSettingsEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  maxRetention: Retention;

  @Column({ type: 'boolean' })
  externalParticipants: boolean;

  @Column({ type: 'text' })
  botName: string;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer' })
  version: number;
}

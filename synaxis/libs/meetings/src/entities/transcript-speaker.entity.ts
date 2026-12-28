import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import { TranscriptEntity } from './transcript.entity.js';

/**
 * Someone the provider heard in a transcript, and the participant they
 * are once mapped (`mappedBy`: `identity` for a matching address, or the
 * `sub` of who mapped them by hand).
 */
@Entity({ name: 'transcript_speakers' })
export class TranscriptSpeakerEntity {
  @PrimaryColumn({ type: 'uuid' })
  transcriptId: string;

  @PrimaryColumn({ type: 'text' })
  speakerKey: string;

  @ManyToOne(() => TranscriptEntity, (t) => t.speakers, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({ name: 'transcript_id' })
  transcript?: Relation<TranscriptEntity>;

  @Column({ type: 'text' })
  label: string;

  /** The address the provider saw, lowercased; used only to map. */
  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'uuid', nullable: true })
  participantId: string | null;

  @Column({ type: 'text', nullable: true })
  mappedBy: string | null;
}

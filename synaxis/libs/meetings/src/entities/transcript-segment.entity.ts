import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';

import { TranscriptEntity } from './transcript.entity.js';

/** One stretch of speech; inserted in batches, read in pages by `ordinal`. */
@Entity({ name: 'transcript_segments' })
export class TranscriptSegmentEntity {
  @PrimaryColumn({ type: 'uuid' })
  transcriptId: string;

  @PrimaryColumn({ type: 'integer' })
  ordinal: number;

  @ManyToOne(() => TranscriptEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'transcript_id' })
  transcript?: TranscriptEntity;

  @Column({ type: 'text', nullable: true })
  speakerKey: string | null;

  @Column({ type: 'integer' })
  startMs: number;

  @Column({ type: 'integer' })
  endMs: number;

  @Column({ type: 'text' })
  text: string;
}

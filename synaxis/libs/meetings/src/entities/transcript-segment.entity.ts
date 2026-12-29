import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';

import { TranscriptEntity } from './transcript.entity.js';

/**
 * One stretch of speech; inserted in batches, read in pages by `ordinal`.
 * A live transcript's segments carry where each came from (`sourceKey`),
 * so a delivery seen before adds nothing.
 */
@Entity({ name: 'transcript_segments' })
@Index('uq_transcript_segments_source', ['transcriptId', 'sourceKey'], {
  unique: true,
  where: 'source_key IS NOT NULL',
})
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

  @Column({ type: 'text', nullable: true })
  sourceKey: string | null;
}

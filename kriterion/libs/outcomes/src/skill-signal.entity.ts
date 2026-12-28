import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

/** What a skill signal says (docs/skill-evolution.md, Signals). */
export type SkillSignalKind = 'opportunity' | 'struggling';

/**
 * A skill signal detected from outcomes: an opportunity (an agent and
 * template whose work goes well, mostly without a skill) or a struggling
 * skill version. Kept once per organization, kind, subject and four-week
 * window (the unique index makes detecting it again, on any instance, a
 * no-op), announced as `skill-opportunity.detected` or
 * `skill-version.struggling` with `payload`.
 */
@Entity('skill_signals')
@Check('ck_skill_signals_kind', `kind IN ('opportunity', 'struggling')`)
@Index(
  'uq_skill_signals_subject_window',
  ['organizationId', 'kind', 'subject', 'windowStart'],
  { unique: true },
)
export class SkillSignalEntity {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_skill_signals' })
  id!: string;

  @Column('uuid', { name: 'organization_id' })
  organizationId!: string;

  @Column('text')
  kind!: SkillSignalKind;

  /** `<agentId>:<taskTemplateId>`, or `<skill>@<version>`. */
  @Column('text')
  subject!: string;

  /** The Monday its four-week window starts on (`YYYY-MM-DD`). */
  @Column('date', { name: 'window_start' })
  windowStart!: string;

  /** What was announced. */
  @Column('jsonb')
  payload!: Record<string, unknown>;

  @CreateDateColumn({ name: 'detected_at', type: 'timestamptz' })
  detectedAt!: Date;
}

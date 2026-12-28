import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/**
 * An organization's skill evolution settings (../../../../docs/skill-evolution.md,
 * Settings): whether candidates are evaluated, where and as whom. An
 * organization without a row has the defaults, off.
 */
@Entity({ name: 'skill_evolution_settings' })
@Check(
  'ck_skill_evolution_settings_bar',
  `bar IN ('no_regression', 'improvement')`,
)
export class SkillEvolutionSettingsEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_skill_evolution_settings',
  })
  organizationId: string;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'uuid', nullable: true })
  serviceAccountId: string | null;

  @Column({ type: 'text' })
  bar: ApiTypes.SkillEvolutionBar;

  @Column({ type: 'integer' })
  repetitions: number;

  /** A decimal string of dollars, as Kriterion's `maxCostUsd`. */
  @Column({ type: 'text', nullable: true })
  maxEvaluationCostUsd: string | null;

  @Column({ type: 'integer' })
  maxRevisions: number;

  /**
   * The task template of the curator's extraction tasks (Hephaestus's, in
   * the learning project or the organization's): its agent is the curator.
   */
  @Column({ type: 'uuid', nullable: true })
  curatorTemplateId: string | null;

  /** Kriterion's signals that start an extraction by themselves. */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  extractFrom: ApiTypes.SkillExtractionSignal[];

  /** Extractions signals may start in any seven days. */
  @Column({ type: 'integer', default: 3 })
  maxExtractionsPerWeek: number;

  /** A struggling skill version under this first-round pass rate is improved. */
  @Column({ type: 'double precision', default: 0.5 })
  strugglingBelow: number;

  @Column({ type: 'text' })
  updatedBy: string;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgentsModule } from '@agora/agents';
import { SkillsModule } from '@agora/skills';
import { TenancyModule } from '@agora/tenancy';

import { CandidateMapper } from './candidate.mapper.js';
import { CandidateProgress } from './candidate-progress.js';
import { CandidateReviews } from './candidate-reviews.js';
import { CandidateSubjects } from './candidate-subjects.js';
import { CandidateTrials } from './candidate-trials.js';
import { SkillCandidateComparisonEntity } from './skill-candidate-comparison.entity.js';
import { SkillCandidateRevisionEntity } from './skill-candidate-revision.entity.js';
import { SkillCandidateEntity } from './skill-candidate.entity.js';
import {
  SkillCandidatesController,
  SkillEvolutionSettingsController,
} from './skill-candidates.controller.js';
import { SkillCandidatesService } from './skill-candidates.service.js';
import { SkillEvolutionSettingsEntity } from './skill-evolution-settings.entity.js';
import { SkillEvolutionSettingsService } from './skill-evolution-settings.service.js';

/** Skill candidates, their evaluation and review (../../../../docs/skill-evolution.md). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SkillEvolutionSettingsEntity,
      SkillCandidateEntity,
      SkillCandidateRevisionEntity,
      SkillCandidateComparisonEntity,
    ]),
    TenancyModule,
    SkillsModule,
    AgentsModule,
  ],
  controllers: [SkillCandidatesController, SkillEvolutionSettingsController],
  providers: [
    CandidateMapper,
    SkillEvolutionSettingsService,
    CandidateSubjects,
    CandidateTrials,
    SkillCandidatesService,
    CandidateReviews,
    CandidateProgress,
  ],
  exports: [SkillCandidatesService, SkillEvolutionSettingsService],
})
export class CandidatesModule {}

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { SkillCandidateRevisionEntity } from './skill-candidate-revision.entity.js';
import { SkillVersionEntity } from './skill-version.entity.js';
import { SkillEntity } from './skill.entity.js';
import { SkillMapper } from './skill.mapper.js';
import { SkillsService } from './skills.service.js';

/** Hephaestus's copy of Agora's skills, which runs read (libs/skills). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SkillEntity,
      SkillVersionEntity,
      SkillCandidateRevisionEntity,
    ]),
  ],
  providers: [SkillMapper, SkillsService],
  exports: [SkillsService],
})
export class SkillsModule {}

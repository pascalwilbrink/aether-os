import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { AgentVersionEntity } from '../../libs/agents/src/agent-version.entity.js';
import { AgentEntity } from '../../libs/agents/src/agent.entity.js';
import { SkillCandidateComparisonEntity } from '../../libs/candidates/src/skill-candidate-comparison.entity.js';
import { SkillExtractionEntity } from '../../libs/candidates/src/skill-extraction.entity.js';
import { SkillCandidateRevisionEntity } from '../../libs/candidates/src/skill-candidate-revision.entity.js';
import { SkillCandidateEntity } from '../../libs/candidates/src/skill-candidate.entity.js';
import { SkillEvolutionSettingsEntity } from '../../libs/candidates/src/skill-evolution-settings.entity.js';
import { CouncilVersionEntity } from '../../libs/councils/src/council-version.entity.js';
import { CouncilEntity } from '../../libs/councils/src/council.entity.js';
import { SkillVersionEntity } from '../../libs/skills/src/skill-version.entity.js';
import { SkillEntity } from '../../libs/skills/src/skill.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  AgentEntity,
  AgentVersionEntity,
  SkillEntity,
  SkillVersionEntity,
  CouncilEntity,
  CouncilVersionEntity,
  SkillEvolutionSettingsEntity,
  SkillCandidateEntity,
  SkillCandidateRevisionEntity,
  SkillCandidateComparisonEntity,
  SkillExtractionEntity,
  OutboxMessageEntity,
  AccessChangeEntity,
  InboxMessageEntity,
  RateLimitWindowEntity,
];

import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  EvaluationEntity,
  EvaluationResultEntity,
} from '@kriterion/evaluations';
import { EvaluatorEntity, EvaluatorVersionEntity } from '@kriterion/evaluators';
import { JudgementEntity } from '@kriterion/judgements';
import {
  AgentVersionRegressionEntity,
  SkillSignalEntity,
  TaskOutcomeEntity,
} from '@kriterion/outcomes';
import { SuiteEntity, SuiteVersionEntity } from '@kriterion/suites';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OutboxMessageEntity,
  InboxMessageEntity,
  EvaluatorEntity,
  EvaluatorVersionEntity,
  JudgementEntity,
  SuiteEntity,
  SuiteVersionEntity,
  EvaluationEntity,
  EvaluationResultEntity,
  TaskOutcomeEntity,
  AgentVersionRegressionEntity,
  SkillSignalEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

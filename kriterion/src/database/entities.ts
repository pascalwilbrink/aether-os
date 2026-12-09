import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { EvaluatorEntity, EvaluatorVersionEntity } from '@kriterion/evaluators';
import { JudgementEntity } from '@kriterion/judgements';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OutboxMessageEntity,
  InboxMessageEntity,
  EvaluatorEntity,
  EvaluatorVersionEntity,
  JudgementEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

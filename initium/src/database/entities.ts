import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { OnboardingEntity } from '../../libs/onboarding/src/onboarding.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OnboardingEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

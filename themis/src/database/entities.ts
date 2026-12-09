import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { PolicySetEntity, PolicySetVersionEntity } from '@themis/policy-sets';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OutboxMessageEntity,
  InboxMessageEntity,
  PolicySetEntity,
  PolicySetVersionEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

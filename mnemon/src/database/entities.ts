import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { AuditEntryEntity } from '../../libs/audit/src/audit-entry.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  AuditEntryEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

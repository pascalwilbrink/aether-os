import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { FileEntity } from '../../libs/files/src/file.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  FileEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

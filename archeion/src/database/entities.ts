import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { CatalogItemEntity, CatalogVersionEntity } from '@archeion/catalog';
import { ProvisioningPlanEntity } from '@archeion/plans';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
  CatalogItemEntity,
  CatalogVersionEntity,
  ProvisioningPlanEntity,
];

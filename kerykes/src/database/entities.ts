import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import {
  OrganizationMemberEntity,
  OrganizationSyncEntity,
  ProjectMemberEntity,
} from '../../libs/memberships/src/membership.entities.js';
import {
  EmailDeliveryEntity,
  InvitationEmailEntity,
  NotificationEntity,
  NotificationPreferenceEntity,
} from '../../libs/notifications/src/notification.entities.js';
import { PushDeliveryEntity } from '../../libs/notifications/src/push-delivery.entity.js';
import { PushSubscriptionEntity } from '../../libs/notifications/src/push-subscription.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  OrganizationMemberEntity,
  ProjectMemberEntity,
  OrganizationSyncEntity,
  NotificationEntity,
  EmailDeliveryEntity,
  InvitationEmailEntity,
  NotificationPreferenceEntity,
  PushSubscriptionEntity,
  PushDeliveryEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];

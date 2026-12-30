import {
  createZodDto,
  zListPushSubscriptionsQuery,
  zPushSubscriptionPage,
  zPushSubscriptionResponse,
  zSetPushSubscriptionPath,
  zSetPushSubscriptionRequest,
} from '@kerykes/core';

/** `:installationId`. */
export class PushSubscriptionParams extends createZodDto(
  zSetPushSubscriptionPath,
) {}
export class ListPushSubscriptionsQuery extends createZodDto(
  zListPushSubscriptionsQuery,
) {}
export class SetPushSubscriptionRequest extends createZodDto(
  zSetPushSubscriptionRequest,
) {}
export class PushSubscriptionResponse extends createZodDto(
  zPushSubscriptionResponse,
) {}
export class PushSubscriptionPage extends createZodDto(zPushSubscriptionPage) {}

import {
  createZodDto,
  zGetWorkQueuePath,
  zListWorkQueueItemsQuery,
  zListWorkQueuesQuery,
  zWorkQueuePage,
  zWorkQueueRequest,
  zWorkQueueResponse,
  zWorkQueueUpdate,
} from '@ergon/core';

export class WorkQueueRequest extends createZodDto(zWorkQueueRequest) {}
export class WorkQueueUpdate extends createZodDto(zWorkQueueUpdate) {}
export class WorkQueueResponse extends createZodDto(zWorkQueueResponse) {}
export class WorkQueuePage extends createZodDto(zWorkQueuePage) {}
export class WorkQueueParams extends createZodDto(zGetWorkQueuePath) {}
export class ListWorkQueuesQuery extends createZodDto(zListWorkQueuesQuery) {}
export class ListWorkQueueItemsQuery extends createZodDto(
  zListWorkQueueItemsQuery,
) {}

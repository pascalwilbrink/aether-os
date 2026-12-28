import { createZodDto, zRecallConnectionRequest } from '@proxenos/core';

export class RecallConnectionRequestBody extends createZodDto(
  zRecallConnectionRequest,
) {}

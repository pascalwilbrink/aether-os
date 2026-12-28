import { createZodDto, zRecallConnection } from '@proxenos/core';

export class RecallConnectionResponse extends createZodDto(zRecallConnection) {}

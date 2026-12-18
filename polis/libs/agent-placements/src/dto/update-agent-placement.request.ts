import { createZodDto, zUpdateAgentPlacementRequest } from '@polis/core';

export class UpdateAgentPlacementRequest extends createZodDto(
  zUpdateAgentPlacementRequest,
) {}

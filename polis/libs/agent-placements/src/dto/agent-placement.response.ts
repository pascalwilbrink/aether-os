import { createZodDto, zAgentPlacementResponse } from '@polis/core';

export class AgentPlacementResponse extends createZodDto(
  zAgentPlacementResponse,
) {}

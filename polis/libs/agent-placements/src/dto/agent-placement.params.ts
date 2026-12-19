import { createZodDto, zGetAgentPlacementPath } from '@polis/core';

export class AgentPlacementParams extends createZodDto(
  zGetAgentPlacementPath,
) {}

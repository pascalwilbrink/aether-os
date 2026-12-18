import { Injectable } from '@nestjs/common';

import {
  AgentPlacementEntity,
  type AgentResponsibility,
} from './agent-placement.entity.js';
import type { AgentPlacementResponse } from './dto/agent-placement.response.js';
import type { UpdateAgentPlacementRequest } from './dto/update-agent-placement.request.js';

export interface PlacementFields {
  departmentId: string | null;
  teamIds: string[];
  responsibilities: AgentResponsibility[];
}

@Injectable()
export class AgentPlacementMapper {
  /** The placement of an agent that was never placed. */
  empty(organizationId: string, agentId: string): AgentPlacementEntity {
    return Object.assign(new AgentPlacementEntity(), {
      organizationId,
      agentId,
      departmentId: null,
      teamIds: [],
      responsibilities: [],
      updatedAt: null,
      version: 0,
    } satisfies AgentPlacementEntity);
  }

  /** What a request asks for: teams sorted and each once, texts trimmed. */
  toFields(dto: UpdateAgentPlacementRequest): PlacementFields {
    return {
      departmentId: dto.departmentId,
      teamIds: [...new Set(dto.teamIds)].sort(),
      responsibilities: dto.responsibilities.map((responsibility) => ({
        description: responsibility.description.trim(),
        ownerPersonId: responsibility.ownerPersonId,
      })),
    };
  }

  toResponse(entity: AgentPlacementEntity): AgentPlacementResponse {
    return {
      agentId: entity.agentId,
      organizationId: entity.organizationId,
      departmentId: entity.departmentId,
      teamIds: entity.teamIds,
      responsibilities: entity.responsibilities.map(
        ({ description, ownerPersonId }) => ({ description, ownerPersonId }),
      ),
      updatedAt: entity.updatedAt?.toISOString() ?? null,
      version: entity.version,
    };
  }
}

/** Whether a placement already is what's asked for. */
export function samePlacement(
  current: PlacementFields,
  wanted: PlacementFields,
): boolean {
  return (
    current.departmentId === wanted.departmentId &&
    current.teamIds.join() === wanted.teamIds.join() &&
    current.responsibilities.length === wanted.responsibilities.length &&
    current.responsibilities.every(
      (responsibility, index) =>
        responsibility.description ===
          wanted.responsibilities[index].description &&
        responsibility.ownerPersonId ===
          wanted.responsibilities[index].ownerPersonId,
    )
  );
}

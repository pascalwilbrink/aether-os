import { createZodDto, zAgentEvaluation } from '@agora/core';

export class AgentEvaluationRequest extends createZodDto(zAgentEvaluation) {}

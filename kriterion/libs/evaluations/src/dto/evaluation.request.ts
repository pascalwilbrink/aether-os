import { createZodDto, zEvaluationRequest } from '@kriterion/core';

export class EvaluationRequest extends createZodDto(zEvaluationRequest) {}

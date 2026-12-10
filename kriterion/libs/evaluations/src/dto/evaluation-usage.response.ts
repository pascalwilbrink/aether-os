import { createZodDto, zEvaluationUsageResponse } from '@kriterion/core';

export class EvaluationUsageResponse extends createZodDto(
  zEvaluationUsageResponse,
) {}

import { createZodDto, zEvaluatorVersionResponse } from '@kriterion/core';

export class EvaluatorVersionResponse extends createZodDto(
  zEvaluatorVersionResponse,
) {}

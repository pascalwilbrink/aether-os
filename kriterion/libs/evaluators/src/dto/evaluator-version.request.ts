import { createZodDto, zEvaluatorVersionRequest } from '@kriterion/core';

export class EvaluatorVersionRequest extends createZodDto(
  zEvaluatorVersionRequest,
) {}

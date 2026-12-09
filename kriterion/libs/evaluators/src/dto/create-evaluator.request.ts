import { createZodDto, zCreateEvaluatorRequest } from '@kriterion/core';

export class CreateEvaluatorRequest extends createZodDto(
  zCreateEvaluatorRequest,
) {}

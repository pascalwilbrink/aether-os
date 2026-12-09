import { createZodDto, zUpdateEvaluatorRequest } from '@kriterion/core';

export class UpdateEvaluatorRequest extends createZodDto(
  zUpdateEvaluatorRequest,
) {}

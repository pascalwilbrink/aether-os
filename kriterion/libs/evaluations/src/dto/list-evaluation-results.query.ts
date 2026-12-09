import { createZodDto, zListEvaluationResultsQuery } from '@kriterion/core';

/** `?limit=&cursor=`. */
export class ListEvaluationResultsQuery extends createZodDto(
  zListEvaluationResultsQuery,
) {}

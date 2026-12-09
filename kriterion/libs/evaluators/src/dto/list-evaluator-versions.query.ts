import { createZodDto, zListEvaluatorVersionsQuery } from '@kriterion/core';

/** `?limit=&cursor=`. */
export class ListEvaluatorVersionsQuery extends createZodDto(
  zListEvaluatorVersionsQuery,
) {}

import { createZodDto, zListEvaluatorsQuery } from '@kriterion/core';

/** `?limit=&cursor=`. */
export class ListEvaluatorsQuery extends createZodDto(zListEvaluatorsQuery) {}

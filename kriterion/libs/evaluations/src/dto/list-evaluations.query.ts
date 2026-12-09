import { createZodDto, zListEvaluationsQuery } from '@kriterion/core';

/** `?limit=&cursor=&suiteId=&agentId=`. */
export class ListEvaluationsQuery extends createZodDto(zListEvaluationsQuery) {}

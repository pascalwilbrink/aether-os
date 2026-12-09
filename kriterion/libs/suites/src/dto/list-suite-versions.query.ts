import { createZodDto, zListSuiteVersionsQuery } from '@kriterion/core';

/** `?limit=&cursor=`. */
export class ListSuiteVersionsQuery extends createZodDto(
  zListSuiteVersionsQuery,
) {}

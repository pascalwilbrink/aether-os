import { createZodDto, zListSuitesQuery } from '@kriterion/core';

/** `?limit=&cursor=`. */
export class ListSuitesQuery extends createZodDto(zListSuitesQuery) {}

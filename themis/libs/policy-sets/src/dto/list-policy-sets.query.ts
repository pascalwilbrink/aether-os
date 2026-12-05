import { createZodDto, zListPolicySetsQuery } from '@themis/core';

/** `?projectId=&limit=&cursor=`. */
export class ListPolicySetsQuery extends createZodDto(zListPolicySetsQuery) {}

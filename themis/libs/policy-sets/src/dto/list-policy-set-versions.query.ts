import { createZodDto, zListPolicySetVersionsQuery } from '@themis/core';

/** `?limit=&cursor=`. */
export class ListPolicySetVersionsQuery extends createZodDto(
  zListPolicySetVersionsQuery,
) {}

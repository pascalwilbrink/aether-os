import { createZodDto, zListPolicySetsPath } from '@themis/core';

/** `:organizationId` (a UUID). */
export class PolicySetsParams extends createZodDto(zListPolicySetsPath) {}

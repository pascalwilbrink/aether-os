import { createZodDto, zGetPolicySetPath } from '@themis/core';

/** `:organizationId` and `:policySetId` (UUIDs). */
export class PolicySetParams extends createZodDto(zGetPolicySetPath) {}

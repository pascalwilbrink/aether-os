import { createZodDto, zGetPolicySetVersionPath } from '@themis/core';

/** `:organizationId`, `:policySetId` and `:versionId` (UUIDs). */
export class PolicySetVersionParams extends createZodDto(
  zGetPolicySetVersionPath,
) {}

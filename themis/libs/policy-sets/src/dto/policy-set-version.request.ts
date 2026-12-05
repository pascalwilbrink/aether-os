import { createZodDto, zPolicySetVersionRequest } from '@themis/core';

export class PolicySetVersionRequest extends createZodDto(
  zPolicySetVersionRequest,
) {}

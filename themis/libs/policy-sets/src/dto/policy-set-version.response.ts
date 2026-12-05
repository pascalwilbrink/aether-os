import { createZodDto, zPolicySetVersionResponse } from '@themis/core';

export class PolicySetVersionResponse extends createZodDto(
  zPolicySetVersionResponse,
) {}

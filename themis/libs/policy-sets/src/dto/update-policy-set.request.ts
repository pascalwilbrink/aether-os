import { createZodDto, zUpdatePolicySetRequest } from '@themis/core';

export class UpdatePolicySetRequest extends createZodDto(
  zUpdatePolicySetRequest,
) {}

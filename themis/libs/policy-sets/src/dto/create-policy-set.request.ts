import { createZodDto, zCreatePolicySetRequest } from '@themis/core';

export class CreatePolicySetRequest extends createZodDto(
  zCreatePolicySetRequest,
) {}

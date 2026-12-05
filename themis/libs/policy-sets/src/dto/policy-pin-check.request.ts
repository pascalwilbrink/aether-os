import { createZodDto, zPolicyPinCheckRequest } from '@themis/core';

export class PolicyPinCheckRequest extends createZodDto(
  zPolicyPinCheckRequest,
) {}

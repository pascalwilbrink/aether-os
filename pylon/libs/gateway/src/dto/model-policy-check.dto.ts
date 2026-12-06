import {
  createZodDto,
  zCheckModelPolicyPath,
  zModelPolicyCheckRequest,
  zModelPolicyCheckResponse,
} from '@pylon/core';

/** `:organizationId`. */
export class ModelPolicyCheckParams extends createZodDto(
  zCheckModelPolicyPath,
) {}

export class ModelPolicyCheckRequest extends createZodDto(
  zModelPolicyCheckRequest,
) {}

export class ModelPolicyCheckResponse extends createZodDto(
  zModelPolicyCheckResponse,
) {}

import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@pylon/core';

import {
  ModelPolicyCheckParams,
  ModelPolicyCheckRequest,
  ModelPolicyCheckResponse,
} from './dto/model-policy-check.dto.js';
import { ModelGateway } from './model-gateway.js';

/** Model policy asked before any call (Agora, before it creates an agent version). */
@Controller('organizations/:organizationId/model-policy-checks')
export class ModelPolicyChecksController {
  constructor(private readonly gateway: ModelGateway) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @PlatformAccess('platform:read')
  @ZodSerializerDto(ModelPolicyCheckResponse)
  check(
    @Param() { organizationId }: ModelPolicyCheckParams,
    @Body() body: ModelPolicyCheckRequest,
  ) {
    return this.gateway.checkModelPolicy(organizationId, body);
  }
}

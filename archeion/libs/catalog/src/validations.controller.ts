import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import {
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@archeion/core';

import { CatalogVersionsService } from './catalog-versions.service.js';
import {
  ValidationParams,
  ValidationRequest,
  ValidationResponse,
} from './dto/validation.dto.js';

/** Checking a package without keeping it: what creating a version would refuse. */
@Controller('organizations/:organizationId/validations')
export class ValidationsController {
  constructor(private readonly versions: CatalogVersionsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:write')
  @RateLimit(...RATE_LIMITS.packages)
  @ZodSerializerDto(ValidationResponse)
  validate(
    @Param() _params: ValidationParams,
    @Body() body: ValidationRequest,
  ) {
    return this.versions.validate(body.files);
  }
}

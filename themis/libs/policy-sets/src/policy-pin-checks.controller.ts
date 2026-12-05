import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import { PlatformAccess } from '@themis/core';

import { PolicyPinCheckRequest } from './dto/policy-pin-check.request.js';
import { PolicySetsParams } from './dto/policy-sets.params.js';
import { PolicySetVersionsService } from './policy-set-versions.service.js';

/**
 * For Agora, with its own token: may an agent version in this organization
 * pin this policy set version? 204, or the 409 Agora passes on.
 */
@Controller('organizations/:organizationId/policy-pin-checks')
export class PolicyPinChecksController {
  constructor(private readonly versions: PolicySetVersionsService) {}

  @Post()
  @PlatformAccess('platform:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async check(
    @Param() { organizationId }: PolicySetsParams,
    @Body() { policySetVersionId }: PolicyPinCheckRequest,
  ): Promise<void> {
    await this.versions.assertPinnable(organizationId, policySetVersionId);
  }
}

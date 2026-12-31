import {
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Created,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  RequireRecentSignIn,
  ValidationProblemException,
  ZodSerializerDto,
} from '@polis/core';

import { OrganizationParams } from '../dto/organization.params.js';
import {
  ListOrganizationExportsQuery,
  OrganizationExportDownload,
  OrganizationExportPage,
  OrganizationExportParams,
  OrganizationExportResponse,
} from './dto.js';
import { OrganizationExportWorker } from './organization-export.worker.js';
import { OrganizationExportsService } from './organization-exports.service.js';

/**
 * Exporting an organization's data (docs/export.md): owners who are people,
 * who signed in within 5 minutes to ask and to download.
 */
@Controller('organizations/:organizationId/exports')
export class OrganizationExportsController {
  constructor(
    private readonly exports: OrganizationExportsService,
    private readonly worker: OrganizationExportWorker,
  ) {}

  /** 201 for a new export, 200 for the one this `Idempotency-Key` asked for. */
  @Post()
  @RequirePermission('org:export')
  @RequireRecentSignIn(300)
  @RateLimit(...RATE_LIMITS.organizationsExport)
  @Created()
  @ZodSerializerDto(OrganizationExportResponse)
  async create(
    @Param() { organizationId }: OrganizationParams,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!idempotencyKey || idempotencyKey.length > 200) {
      throw new ValidationProblemException([
        {
          pointer: null,
          parameter: 'Idempotency-Key',
          code: idempotencyKey ? 'INVALID' : 'REQUIRED',
          detail:
            'An Idempotency-Key header of 1 to 200 characters is required.',
        },
      ]);
    }
    const { view, created } = await this.exports.request(
      organizationId,
      idempotencyKey,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return view;
  }

  @Get()
  @RequirePermission('org:export')
  @ZodSerializerDto(OrganizationExportPage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() { limit, cursor }: ListOrganizationExportsQuery,
  ) {
    return this.exports.list(organizationId, { limit, cursor });
  }

  @Get(':exportId')
  @RequirePermission('org:export')
  @ZodSerializerDto(OrganizationExportResponse)
  get(@Param() { organizationId, exportId }: OrganizationExportParams) {
    return this.exports.get(organizationId, exportId);
  }

  @Get(':exportId/download')
  @RequirePermission('org:export')
  @RequireRecentSignIn(300)
  @ZodSerializerDto(OrganizationExportDownload)
  download(@Param() { organizationId, exportId }: OrganizationExportParams) {
    return this.worker.download(organizationId, exportId);
  }
}

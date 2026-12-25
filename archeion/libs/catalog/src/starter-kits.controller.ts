import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  ETag,
  PlatformAccess,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@archeion/core';
import { PackageDownloadResponse } from './dto/validation.dto.js';
import {
  CreateStarterKitRequest,
  ListStarterKitsQuery,
  ListStarterKitVersionsQuery,
  StarterKitPackageRequest,
  StarterKitPage,
  StarterKitParams,
  StarterKitResponse,
  StarterKitsParams,
  StarterKitVersionPage,
  StarterKitVersionParams,
  StarterKitVersionResponse,
  UpdateStarterKitRequest,
} from './dto/starter-kits.dto.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';

const KIND = 'starter_kit';

/**
 * The organization's starter kits and their versions
 * (`../../docs/archeion.md`, The API). Platform services read them with
 * `platform:read` (Initium applying a plan, Hephaestus a scaffold).
 */
@Controller('organizations/:organizationId/starter-kits')
export class StarterKitsController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
  ) {}

  @Post()
  @Created()
  @RequirePermission('org:template:write')
  @ZodSerializerDto(StarterKitResponse)
  @ETag()
  create(
    @Param() { organizationId }: StarterKitsParams,
    @Body() body: CreateStarterKitRequest,
  ) {
    return this.catalog.create(KIND, organizationId, body);
  }

  @Get()
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(StarterKitPage)
  list(
    @Param() { organizationId }: StarterKitsParams,
    @Query() { limit, cursor, ...filters }: ListStarterKitsQuery,
  ) {
    return this.catalog.list(KIND, organizationId, filters, { limit, cursor });
  }

  @Get(':starterKitId')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(StarterKitResponse)
  @ETag()
  findById(@Param() { organizationId, starterKitId }: StarterKitParams) {
    return this.catalog.findById(KIND, organizationId, starterKitId);
  }

  @Put(':starterKitId')
  @RequirePermission('org:template:write')
  @ZodSerializerDto(StarterKitResponse)
  @ETag()
  update(
    @Param() { organizationId, starterKitId }: StarterKitParams,
    @Body() body: UpdateStarterKitRequest,
  ) {
    return this.catalog.update(KIND, organizationId, starterKitId, {
      displayName: body.displayName,
      description: body.description,
      category: body.category ?? null,
      tags: body.tags,
    });
  }

  @Post(':starterKitId/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:write')
  @ZodSerializerDto(StarterKitResponse)
  @ETag()
  archive(@Param() { organizationId, starterKitId }: StarterKitParams) {
    return this.catalog.archive(KIND, organizationId, starterKitId);
  }

  @Post(':starterKitId/versions')
  @Created()
  @RequirePermission('org:template:write')
  @RateLimit(...RATE_LIMITS.packages)
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  createVersion(
    @Param() { organizationId, starterKitId }: StarterKitParams,
    @Body() body: StarterKitPackageRequest,
  ) {
    return this.versions.create(KIND, organizationId, starterKitId, body.files);
  }

  @Get(':starterKitId/versions')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(StarterKitVersionPage)
  listVersions(
    @Param() { organizationId, starterKitId }: StarterKitParams,
    @Query() { limit, cursor, status, version }: ListStarterKitVersionsQuery,
  ) {
    return this.versions.list(
      KIND,
      organizationId,
      starterKitId,
      { status, version },
      { limit, cursor },
    );
  }

  @Get(':starterKitId/versions/:versionId')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  findVersion(
    @Param()
    { organizationId, starterKitId, versionId }: StarterKitVersionParams,
  ) {
    return this.versions.findById(
      KIND,
      organizationId,
      starterKitId,
      versionId,
    );
  }

  @Put(':starterKitId/versions/:versionId')
  @RequirePermission('org:template:write')
  @RateLimit(...RATE_LIMITS.packages)
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  updateVersion(
    @Param()
    { organizationId, starterKitId, versionId }: StarterKitVersionParams,
    @Body() body: StarterKitPackageRequest,
  ) {
    return this.versions.update(
      KIND,
      organizationId,
      starterKitId,
      versionId,
      body.files,
    );
  }

  @Post(':starterKitId/versions/:versionId/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  publish(
    @Param()
    { organizationId, starterKitId, versionId }: StarterKitVersionParams,
  ) {
    return this.versions.publish(KIND, organizationId, starterKitId, versionId);
  }

  @Post(':starterKitId/versions/:versionId/deprecate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  deprecate(
    @Param()
    { organizationId, starterKitId, versionId }: StarterKitVersionParams,
  ) {
    return this.versions.deprecate(
      KIND,
      organizationId,
      starterKitId,
      versionId,
    );
  }

  @Get(':starterKitId/versions/:versionId/package')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(PackageDownloadResponse)
  download(
    @Param()
    { organizationId, starterKitId, versionId }: StarterKitVersionParams,
  ) {
    return this.versions.download(
      KIND,
      organizationId,
      starterKitId,
      versionId,
    );
  }
}

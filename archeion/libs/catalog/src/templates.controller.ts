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
  CreateTemplateRequest,
  ListTemplatesQuery,
  ListTemplateVersionsQuery,
  TemplatePackageRequest,
  TemplatePage,
  TemplateParams,
  TemplateResponse,
  TemplatesParams,
  TemplateVersionPage,
  TemplateVersionParams,
  TemplateVersionResponse,
  UpdateTemplateRequest,
} from './dto/templates.dto.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';

const KIND = 'template';

/**
 * The organization's templates and their versions
 * (`../../docs/archeion.md`, The API). Platform services read them with
 * `platform:read` (Initium applying a plan, Hephaestus a scaffold).
 */
@Controller('organizations/:organizationId/templates')
export class TemplatesController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
  ) {}

  @Post()
  @Created()
  @RequirePermission('org:template:write')
  @ZodSerializerDto(TemplateResponse)
  @ETag()
  create(
    @Param() { organizationId }: TemplatesParams,
    @Body() body: CreateTemplateRequest,
  ) {
    return this.catalog.create(KIND, organizationId, body);
  }

  @Get()
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(TemplatePage)
  list(
    @Param() { organizationId }: TemplatesParams,
    @Query() { limit, cursor, ...filters }: ListTemplatesQuery,
  ) {
    return this.catalog.list(KIND, organizationId, filters, { limit, cursor });
  }

  @Get(':templateId')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(TemplateResponse)
  @ETag()
  findById(@Param() { organizationId, templateId }: TemplateParams) {
    return this.catalog.findById(KIND, organizationId, templateId);
  }

  @Put(':templateId')
  @RequirePermission('org:template:write')
  @ZodSerializerDto(TemplateResponse)
  @ETag()
  update(
    @Param() { organizationId, templateId }: TemplateParams,
    @Body() body: UpdateTemplateRequest,
  ) {
    return this.catalog.update(KIND, organizationId, templateId, {
      displayName: body.displayName,
      description: body.description,
      category: body.category ?? null,
      tags: body.tags,
    });
  }

  @Post(':templateId/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:write')
  @ZodSerializerDto(TemplateResponse)
  @ETag()
  archive(@Param() { organizationId, templateId }: TemplateParams) {
    return this.catalog.archive(KIND, organizationId, templateId);
  }

  @Post(':templateId/versions')
  @Created()
  @RequirePermission('org:template:write')
  @RateLimit(...RATE_LIMITS.packages)
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  createVersion(
    @Param() { organizationId, templateId }: TemplateParams,
    @Body() body: TemplatePackageRequest,
  ) {
    return this.versions.create(KIND, organizationId, templateId, body.files);
  }

  @Get(':templateId/versions')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(TemplateVersionPage)
  listVersions(
    @Param() { organizationId, templateId }: TemplateParams,
    @Query() { limit, cursor, status, version }: ListTemplateVersionsQuery,
  ) {
    return this.versions.list(
      KIND,
      organizationId,
      templateId,
      { status, version },
      { limit, cursor },
    );
  }

  @Get(':templateId/versions/:versionId')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  findVersion(
    @Param() { organizationId, templateId, versionId }: TemplateVersionParams,
  ) {
    return this.versions.findById(KIND, organizationId, templateId, versionId);
  }

  @Put(':templateId/versions/:versionId')
  @RequirePermission('org:template:write')
  @RateLimit(...RATE_LIMITS.packages)
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  updateVersion(
    @Param() { organizationId, templateId, versionId }: TemplateVersionParams,
    @Body() body: TemplatePackageRequest,
  ) {
    return this.versions.update(
      KIND,
      organizationId,
      templateId,
      versionId,
      body.files,
    );
  }

  @Post(':templateId/versions/:versionId/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  publish(
    @Param() { organizationId, templateId, versionId }: TemplateVersionParams,
  ) {
    return this.versions.publish(KIND, organizationId, templateId, versionId);
  }

  @Post(':templateId/versions/:versionId/deprecate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  deprecate(
    @Param() { organizationId, templateId, versionId }: TemplateVersionParams,
  ) {
    return this.versions.deprecate(KIND, organizationId, templateId, versionId);
  }

  @Get(':templateId/versions/:versionId/package')
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @ZodSerializerDto(PackageDownloadResponse)
  download(
    @Param() { organizationId, templateId, versionId }: TemplateVersionParams,
  ) {
    return this.versions.download(KIND, organizationId, templateId, versionId);
  }
}

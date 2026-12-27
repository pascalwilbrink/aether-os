import { Controller, Get, Param, Query } from '@nestjs/common';

import { Authenticated, ETag, ZodSerializerDto } from '@archeion/core';

import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';
import {
  ListSharedStarterKitsQuery,
  ListSharedStarterKitVersionsQuery,
  ListSharedTemplatesQuery,
  ListSharedTemplateVersionsQuery,
  SharedStarterKitParams,
  SharedStarterKitVersionParams,
  SharedTemplateParams,
  SharedTemplateVersionParams,
} from './dto/shared.dto.js';
import {
  StarterKitPage,
  StarterKitResponse,
  StarterKitVersionPage,
  StarterKitVersionResponse,
} from './dto/starter-kits.dto.js';
import {
  TemplatePage,
  TemplateResponse,
  TemplateVersionPage,
  TemplateVersionResponse,
} from './dto/templates.dto.js';
import { SHARED_CATALOG } from './shared-catalog.js';

/**
 * The shared catalog's templates (`../../docs/archeion.md`, The shared
 * catalog): read-only, for any valid token. Archeion loads them itself
 * (`SharedCatalogLoader`).
 */
@Controller('shared/templates')
@Authenticated()
export class SharedTemplatesController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
  ) {}

  @Get()
  @ZodSerializerDto(TemplatePage)
  list(@Query() { limit, cursor, ...filters }: ListSharedTemplatesQuery) {
    return this.catalog.list('template', SHARED_CATALOG, filters, {
      limit,
      cursor,
    });
  }

  @Get(':templateId')
  @ZodSerializerDto(TemplateResponse)
  @ETag()
  findById(@Param() { templateId }: SharedTemplateParams) {
    return this.catalog.findById('template', SHARED_CATALOG, templateId);
  }

  @Get(':templateId/versions')
  @ZodSerializerDto(TemplateVersionPage)
  listVersions(
    @Param() { templateId }: SharedTemplateParams,
    @Query()
    { limit, cursor, status, version }: ListSharedTemplateVersionsQuery,
  ) {
    return this.versions.list(
      'template',
      SHARED_CATALOG,
      templateId,
      { status, version },
      { limit, cursor },
    );
  }

  @Get(':templateId/versions/:versionId')
  @ZodSerializerDto(TemplateVersionResponse)
  @ETag('revision')
  findVersion(@Param() { templateId, versionId }: SharedTemplateVersionParams) {
    return this.versions.findById(
      'template',
      SHARED_CATALOG,
      templateId,
      versionId,
    );
  }
}

/** The shared catalog's starter kits: read-only, for any valid token. */
@Controller('shared/starter-kits')
@Authenticated()
export class SharedStarterKitsController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
  ) {}

  @Get()
  @ZodSerializerDto(StarterKitPage)
  list(@Query() { limit, cursor, ...filters }: ListSharedStarterKitsQuery) {
    return this.catalog.list('starter_kit', SHARED_CATALOG, filters, {
      limit,
      cursor,
    });
  }

  @Get(':starterKitId')
  @ZodSerializerDto(StarterKitResponse)
  @ETag()
  findById(@Param() { starterKitId }: SharedStarterKitParams) {
    return this.catalog.findById('starter_kit', SHARED_CATALOG, starterKitId);
  }

  @Get(':starterKitId/versions')
  @ZodSerializerDto(StarterKitVersionPage)
  listVersions(
    @Param() { starterKitId }: SharedStarterKitParams,
    @Query()
    { limit, cursor, status, version }: ListSharedStarterKitVersionsQuery,
  ) {
    return this.versions.list(
      'starter_kit',
      SHARED_CATALOG,
      starterKitId,
      { status, version },
      { limit, cursor },
    );
  }

  @Get(':starterKitId/versions/:versionId')
  @ZodSerializerDto(StarterKitVersionResponse)
  @ETag('revision')
  findVersion(
    @Param() { starterKitId, versionId }: SharedStarterKitVersionParams,
  ) {
    return this.versions.findById(
      'starter_kit',
      SHARED_CATALOG,
      starterKitId,
      versionId,
    );
  }
}

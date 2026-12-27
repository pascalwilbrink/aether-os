import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { ETag, RequirePermission, ZodSerializerDto } from '@archeion/core';

import { CatalogSharesService } from './catalog-shares.service.js';
import type { CatalogKind } from './catalog-kind.js';
import {
  CatalogShareParams,
  CatalogSharePage,
  CatalogShareResponse,
  CatalogSharesParams,
  CatalogShareVersionParams,
  CreateCatalogShareRequest,
  ListCatalogSharesQuery,
  ListCatalogShareVersionsQuery,
  ListItemSharesQuery,
  ListStarterKitSharesQuery,
  SharedVersionPage,
  SharedVersionResponse,
  StarterKitShareParams,
  TemplateShareParams,
} from './dto/shares.dto.js';
import { StarterKitParams } from './dto/starter-kits.dto.js';
import { TemplateParams } from './dto/templates.dto.js';

/** Offering, listing and revoking: the same for both kinds. */
async function offer(
  shares: CatalogSharesService,
  kind: CatalogKind,
  organizationId: string,
  itemId: string,
  recipient: string,
  response: Response,
) {
  const { share, created } = await shares.offer(
    kind,
    organizationId,
    itemId,
    recipient,
  );
  response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
  if (created) response.setHeader('ETag', `"${share.version}"`);
  return share;
}

/**
 * Offering a template to another organization, its shares, revoking one
 * (`../../docs/archeion.md`, Sharing between organizations).
 */
@Controller('organizations/:organizationId/templates/:templateId/shares')
export class TemplateSharesController {
  constructor(private readonly shares: CatalogSharesService) {}

  @Post()
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  create(
    @Param() { organizationId, templateId }: TemplateParams,
    @Body() body: CreateCatalogShareRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return offer(
      this.shares,
      'template',
      organizationId,
      templateId,
      body.organizationId,
      response,
    );
  }

  @Get()
  @RequirePermission('org:template:read')
  @ZodSerializerDto(CatalogSharePage)
  list(
    @Param() { organizationId, templateId }: TemplateParams,
    @Query() page: ListItemSharesQuery,
  ) {
    return this.shares.listForItem(
      'template',
      organizationId,
      templateId,
      page,
    );
  }

  @Post(':shareId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  @ETag()
  revoke(
    @Param() { organizationId, templateId, shareId }: TemplateShareParams,
  ) {
    return this.shares.revoke('template', organizationId, templateId, shareId);
  }
}

/** The same for a starter kit. */
@Controller('organizations/:organizationId/starter-kits/:starterKitId/shares')
export class StarterKitSharesController {
  constructor(private readonly shares: CatalogSharesService) {}

  @Post()
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  create(
    @Param() { organizationId, starterKitId }: StarterKitParams,
    @Body() body: CreateCatalogShareRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return offer(
      this.shares,
      'starter_kit',
      organizationId,
      starterKitId,
      body.organizationId,
      response,
    );
  }

  @Get()
  @RequirePermission('org:template:read')
  @ZodSerializerDto(CatalogSharePage)
  list(
    @Param() { organizationId, starterKitId }: StarterKitParams,
    @Query() page: ListStarterKitSharesQuery,
  ) {
    return this.shares.listForItem(
      'starter_kit',
      organizationId,
      starterKitId,
      page,
    );
  }

  @Post(':shareId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  @ETag()
  revoke(
    @Param() { organizationId, starterKitId, shareId }: StarterKitShareParams,
  ) {
    return this.shares.revoke(
      'starter_kit',
      organizationId,
      starterKitId,
      shareId,
    );
  }
}

/** What other organizations offered this one: reading, accepting, declining. */
@Controller('organizations/:organizationId/catalog-shares')
export class CatalogSharesController {
  constructor(private readonly shares: CatalogSharesService) {}

  @Get()
  @RequirePermission('org:template:read')
  @ZodSerializerDto(CatalogSharePage)
  list(
    @Param() { organizationId }: CatalogSharesParams,
    @Query() { limit, cursor, status, kind }: ListCatalogSharesQuery,
  ) {
    return this.shares.listIncoming(
      organizationId,
      { status, kind },
      { limit, cursor },
    );
  }

  @Get(':shareId')
  @RequirePermission('org:template:read')
  @ZodSerializerDto(CatalogShareResponse)
  @ETag()
  findById(@Param() { organizationId, shareId }: CatalogShareParams) {
    return this.shares.findIncoming(organizationId, shareId);
  }

  @Post(':shareId/accept')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  @ETag()
  accept(@Param() { organizationId, shareId }: CatalogShareParams) {
    return this.shares.accept(organizationId, shareId);
  }

  @Post(':shareId/decline')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:publish')
  @ZodSerializerDto(CatalogShareResponse)
  @ETag()
  decline(@Param() { organizationId, shareId }: CatalogShareParams) {
    return this.shares.decline(organizationId, shareId);
  }

  @Get(':shareId/versions')
  @RequirePermission('org:template:read')
  @ZodSerializerDto(SharedVersionPage)
  versions(
    @Param() { organizationId, shareId }: CatalogShareParams,
    @Query() page: ListCatalogShareVersionsQuery,
  ) {
    return this.shares.listVersions(organizationId, shareId, page);
  }

  @Get(':shareId/versions/:versionId')
  @RequirePermission('org:template:read')
  @ZodSerializerDto(SharedVersionResponse)
  version(
    @Param() { organizationId, shareId, versionId }: CatalogShareVersionParams,
  ) {
    return this.shares.findVersion(organizationId, shareId, versionId);
  }
}

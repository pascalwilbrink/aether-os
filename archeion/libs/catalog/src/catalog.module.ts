import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { PackagesModule } from '@archeion/packages';
import { TenancyModule } from '@archeion/tenancy';

import { CatalogItemEntity } from './catalog-item.entity.js';
import { CatalogShareRecords } from './catalog-share-records.service.js';
import { CatalogShareEntity } from './catalog-share.entity.js';
import { CatalogShareMapper } from './catalog-share.mapper.js';
import {
  CatalogSharesController,
  StarterKitSharesController,
  TemplateSharesController,
} from './catalog-shares.controller.js';
import { CatalogSharesService } from './catalog-shares.service.js';
import { CatalogPackages } from './catalog-packages.service.js';
import { CatalogVersionEntity } from './catalog-version.entity.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogMapper } from './catalog.mapper.js';
import { CatalogService } from './catalog.service.js';
import { CompositionsController } from './compositions.controller.js';
import { CompositionsService } from './compositions.service.js';
import {
  SharedStarterKitsController,
  SharedTemplatesController,
} from './shared-catalog.controller.js';
import { SharedCatalogLoader } from './shared-catalog.loader.js';
import { SharedPackageEntity } from './shared-package.entity.js';
import { StarterKitsController } from './starter-kits.controller.js';
import { TemplatesController } from './templates.controller.js';
import { ValidationsController } from './validations.controller.js';

/** Templates, starter kits and their versions (an organization's, and the shared catalog's); composing and rendering them. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CatalogItemEntity,
      CatalogVersionEntity,
      SharedPackageEntity,
      CatalogShareEntity,
    ]),
    TenancyModule,
    PackagesModule,
  ],
  controllers: [
    TemplatesController,
    StarterKitsController,
    ValidationsController,
    CompositionsController,
    SharedTemplatesController,
    SharedStarterKitsController,
    TemplateSharesController,
    StarterKitSharesController,
    CatalogSharesController,
  ],
  providers: [
    CatalogService,
    CatalogVersionsService,
    CatalogMapper,
    CompositionsService,
    CatalogPackages,
    SharedCatalogLoader,
    CatalogShareRecords,
    CatalogShareMapper,
    CatalogSharesService,
  ],
  exports: [CatalogService, CatalogVersionsService, CompositionsService],
})
export class CatalogModule {}

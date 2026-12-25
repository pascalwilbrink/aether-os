import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { PackagesModule } from '@archeion/packages';
import { TenancyModule } from '@archeion/tenancy';

import { CatalogItemEntity } from './catalog-item.entity.js';
import { CatalogVersionEntity } from './catalog-version.entity.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogMapper } from './catalog.mapper.js';
import { CatalogService } from './catalog.service.js';
import { StarterKitsController } from './starter-kits.controller.js';
import { TemplatesController } from './templates.controller.js';
import { ValidationsController } from './validations.controller.js';

/** Templates, starter kits and their versions. */
@Module({
  imports: [
    TypeOrmModule.forFeature([CatalogItemEntity, CatalogVersionEntity]),
    TenancyModule,
    PackagesModule,
  ],
  controllers: [
    TemplatesController,
    StarterKitsController,
    ValidationsController,
  ],
  providers: [CatalogService, CatalogVersionsService, CatalogMapper],
  exports: [CatalogService, CatalogVersionsService],
})
export class CatalogModule {}

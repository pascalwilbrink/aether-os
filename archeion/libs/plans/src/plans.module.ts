import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CatalogModule } from '@archeion/catalog';
import { TenancyModule } from '@archeion/tenancy';

import { PlansController } from './plans.controller.js';
import { PlansMapper } from './plans.mapper.js';
import { PlansService } from './plans.service.js';
import { ProvisioningPlanEntity } from './provisioning-plan.entity.js';

/** Provisioning plans: compositions kept as steps for Initium to apply. */
@Module({
  imports: [
    TypeOrmModule.forFeature([ProvisioningPlanEntity]),
    TenancyModule,
    CatalogModule,
  ],
  controllers: [PlansController],
  providers: [PlansService, PlansMapper],
})
export class PlansModule {}

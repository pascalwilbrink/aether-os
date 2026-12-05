import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { RegoModule } from '@themis/rego';
import { TenancyModule } from '@themis/tenancy';

import { PolicyPinChecksController } from './policy-pin-checks.controller.js';
import { PolicySetVersionEntity } from './policy-set-version.entity.js';
import { PolicySetVersionMapper } from './policy-set-version.mapper.js';
import { PolicySetVersionsController } from './policy-set-versions.controller.js';
import { PolicySetVersionsService } from './policy-set-versions.service.js';
import { PolicySetEntity } from './policy-set.entity.js';
import { PolicySetMapper } from './policy-set.mapper.js';
import { PolicySetsController } from './policy-sets.controller.js';
import { PolicySetsService } from './policy-sets.service.js';

/** Policy sets and their versions, checked with OPA before they're published. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PolicySetEntity, PolicySetVersionEntity]),
    TenancyModule,
    RegoModule,
  ],
  controllers: [
    PolicySetsController,
    PolicySetVersionsController,
    PolicyPinChecksController,
  ],
  providers: [
    PolicySetsService,
    PolicySetMapper,
    PolicySetVersionsService,
    PolicySetVersionMapper,
  ],
  exports: [PolicySetsService, PolicySetVersionsService],
})
export class PolicySetsModule {}

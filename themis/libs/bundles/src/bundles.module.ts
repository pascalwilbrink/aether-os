import { Module } from '@nestjs/common';

import { PolicySetsModule } from '@themis/policy-sets';
import { RegoModule } from '@themis/rego';

import { BundlesController } from './bundles.controller.js';
import { BundlesService } from './bundles.service.js';

/** The platform's OPA bundle (`GET /v1/bundles/aether`). */
@Module({
  imports: [PolicySetsModule, RegoModule],
  controllers: [BundlesController],
  providers: [BundlesService],
})
export class BundlesModule {}

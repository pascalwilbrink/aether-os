import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  TENANT_PURGE_OPTIONS,
  TenantPurger,
  type Env,
  type TenantPurgeOptions,
} from '@polis/core';

import {
  ORGANIZATION_DELETION_POLLER_OPTIONS,
  OrganizationDeletionPoller,
} from './organization-deletion.poller.js';
import {
  ORGANIZATION_DELETION_OPTIONS,
  OrganizationDeletionService,
} from './organization-deletion.service.js';
import { OrganizationPurgeEntity } from './organization-purge.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { OrganizationMapper } from './organization.mapper.js';
import { OrganizationSettingsController } from './organization-settings.controller.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([OrganizationEntity, OrganizationPurgeEntity]),
  ],
  controllers: [OrganizationsController, OrganizationSettingsController],
  providers: [
    OrganizationsService,
    OrganizationMapper,
    OrganizationDeletionService,
    OrganizationDeletionPoller,
    // Polis's own rows of a deleted organization, once every service has
    // purged its own (docs/deletion.md); the organization stays a tombstone.
    TenantPurger,
    {
      provide: TENANT_PURGE_OPTIONS,
      useValue: {
        exclude: ['organizations', 'organization_purges'],
      } satisfies TenantPurgeOptions,
    },
    {
      provide: ORGANIZATION_DELETION_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        graceDays: config.get('ORGANIZATION_DELETION_GRACE_DAYS', {
          infer: true,
        }),
        purgingServices: config.get('ORGANIZATION_PURGING_SERVICES', {
          infer: true,
        }),
      }),
    },
    {
      provide: ORGANIZATION_DELETION_POLLER_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        intervalMs: config.get('ORGANIZATION_DELETION_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
  ],
  // TenantPurger too: Polis's own rows of a deleted project (ProjectsService).
  exports: [OrganizationsService, OrganizationDeletionService, TenantPurger],
})
export class OrganizationsModule {}

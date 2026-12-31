import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  ClientCredentialsServiceTokens,
  LoculusOrganizationFiles,
  TENANT_PURGE_OPTIONS,
  TenantExportModule,
  TenantPurger,
  UnconfiguredOrganizationFiles,
  type Env,
  type TenantPurgeOptions,
} from '@polis/core';

import { OrganizationExportFileDeletionEntity } from './exports/organization-export-file-deletion.entity.js';
import { OrganizationExportPartEntity } from './exports/organization-export-part.entity.js';
import {
  ORGANIZATION_EXPORT_POLLER_OPTIONS,
  OrganizationExportPoller,
} from './exports/organization-export.poller.js';
import { OrganizationExportEntity } from './exports/organization-export.entity.js';
import { OrganizationExportWorker } from './exports/organization-export.worker.js';
import { OrganizationExportsController } from './exports/organization-exports.controller.js';
import {
  ORGANIZATION_EXPORT_OPTIONS,
  OrganizationExportsService,
} from './exports/organization-exports.service.js';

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
    TypeOrmModule.forFeature([
      OrganizationEntity,
      OrganizationPurgeEntity,
      OrganizationExportEntity,
      OrganizationExportPartEntity,
      OrganizationExportFileDeletionEntity,
    ]),
    // Polis's own part of an organization's export (docs/export.md), written
    // by its poller rather than from its own event (listen: false).
    TenantExportModule.forRoot({
      listen: false,
      options: {
        tableColumns: [
          { table: 'organizations', column: 'id', tenant: 'organization' },
        ],
        exclude: [
          'organization_exports',
          'organization_export_parts',
          'organization_export_file_deletions',
          'organization_purges',
        ],
      },
      inject: [ConfigService],
      files: (config: ConfigService<Env, true>) => {
        const baseUrl = config.get('LOCULUS_URL', { infer: true });
        const secret = config.get('PISTIS_CLIENT_SECRET', { infer: true });
        if (!baseUrl || !secret) return new UnconfiguredOrganizationFiles();
        return new LoculusOrganizationFiles(
          baseUrl,
          new ClientCredentialsServiceTokens({
            issuer: config.get('PISTIS_ISSUER', { infer: true }),
            clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
            clientSecret: secret,
            scope: 'files:manage',
          }),
        );
      },
    }),
  ],
  controllers: [
    OrganizationsController,
    OrganizationSettingsController,
    OrganizationExportsController,
  ],
  providers: [
    OrganizationsService,
    OrganizationMapper,
    OrganizationDeletionService,
    OrganizationDeletionPoller,
    OrganizationExportsService,
    OrganizationExportWorker,
    OrganizationExportPoller,
    {
      provide: ORGANIZATION_EXPORT_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        exportingServices: config.get('ORGANIZATION_EXPORTING_SERVICES', {
          infer: true,
        }),
        timeoutHours: config.get('ORGANIZATION_EXPORT_TIMEOUT_HOURS', {
          infer: true,
        }),
        retentionDays: config.get('ORGANIZATION_EXPORT_RETENTION_DAYS', {
          infer: true,
        }),
      }),
    },
    {
      provide: ORGANIZATION_EXPORT_POLLER_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        intervalMs: config.get('ORGANIZATION_EXPORT_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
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
  exports: [
    OrganizationsService,
    OrganizationDeletionService,
    OrganizationExportsService,
    TenantPurger,
  ],
})
export class OrganizationsModule {}

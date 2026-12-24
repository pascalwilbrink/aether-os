import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@mnemon/core';

import { AuditEntryEntity } from './audit-entry.entity.js';
import { AuditPruner } from './audit-pruner.js';
import { AuditController } from './audit.controller.js';
import { AuditMapper } from './audit.mapper.js';
import { AUDIT_OPTIONS, type AuditOptions } from './audit.options.js';
import { AuditRecorder } from './audit.recorder.js';
import { AuditService } from './audit.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The audit log: recorded from every event, read through the API, pruned. */
@Module({
  imports: [TypeOrmModule.forFeature([AuditEntryEntity])],
  controllers: [AuditController],
  providers: [
    AuditService,
    AuditMapper,
    AuditRecorder,
    AuditPruner,
    {
      provide: AUDIT_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): AuditOptions => ({
        retentionMs:
          config.get('AUDIT_RETENTION_DAYS', { infer: true }) * DAY_MS,
        pruneIntervalMs: config.get('AUDIT_PRUNE_INTERVAL_MS', { infer: true }),
      }),
    },
  ],
})
export class AuditModule {}

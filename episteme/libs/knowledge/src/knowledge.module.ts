import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ClientCredentialsServiceTokens, type Env } from '@episteme/core';

import { PersonsModule } from '@episteme/persons';
import { TenancyModule } from '@episteme/tenancy';

import {
  ConceptLookupMissEntity,
  KnowledgeAttachmentEntity,
  KnowledgeAuditEntity,
  KnowledgeCategoryEntity,
  KnowledgeFileDeletionEntity,
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeTypeSchemaEntity,
  KnowledgeReviewRulesEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { KnowledgeConceptImportsService } from './knowledge-concept-imports.service.js';
import { KnowledgeConceptsController } from './knowledge-concepts.controller.js';
import { KnowledgeConceptsService } from './knowledge-concepts.service.js';
import { KnowledgeResourcesController } from './knowledge-resources.controller.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { KnowledgeReviewsService } from './knowledge-reviews.service.js';
import { KnowledgeVersionsController } from './knowledge-versions.controller.js';
import { KnowledgeVersionsService } from './knowledge-versions.service.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeIndexingListener } from './knowledge-indexing.listener.js';
import { KnowledgeStore } from './knowledge.store.js';
import {
  AttachmentFiles,
  LoculusAttachmentFiles,
  UnconfiguredAttachmentFiles,
} from './attachment-files.js';
import { KnowledgeAttachmentsController } from './knowledge-attachments.controller.js';
import { KnowledgeAttachmentsService } from './knowledge-attachments.service.js';
import {
  FILE_SWEEP_OPTIONS,
  KnowledgeFileSweeper,
  type FileSweepOptions,
} from './knowledge-file-sweeper.js';
import { KnowledgePurge } from './knowledge-purge.js';
import { KnowledgeGovernanceController } from './knowledge-governance.controller.js';
import { KnowledgeConversionService } from './knowledge-conversion.service.js';
import { KnowledgeIndexingService } from './knowledge-indexing.service.js';
import { KnowledgeStewardship } from './knowledge-stewardship.service.js';
import { KnowledgeTaxonomyController } from './knowledge-taxonomy.controller.js';
import { KnowledgeTaxonomyService } from './knowledge-taxonomy.service.js';
import { KnowledgeReviewRulesService } from './knowledge-review-rules.service.js';
import { KnowledgeTaxonomyStore } from './knowledge-taxonomy.store.js';
import { KnowledgeRelationshipStore } from './knowledge-relationship.store.js';
import { KnowledgeRelationshipsService } from './knowledge-relationships.service.js';
import {
  KnowledgeSchedulesService,
  SCHEDULE_OPTIONS,
  type ScheduleOptions,
} from './knowledge-schedules.service.js';

/** Knowledge resources, their versions, review, publication and audit; concepts. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      KnowledgeResourceEntity,
      KnowledgeVersionEntity,
      KnowledgeReviewEntity,
      KnowledgeAuditEntity,
      ConceptLookupMissEntity,
      KnowledgeRelationshipEntity,
      KnowledgeAttachmentEntity,
      KnowledgeFileDeletionEntity,
      KnowledgeCategoryEntity,
      KnowledgeTypeSchemaEntity,
      KnowledgeReviewRulesEntity,
    ]),
    PersonsModule,
    TenancyModule,
  ],
  controllers: [
    KnowledgeResourcesController,
    KnowledgeVersionsController,
    KnowledgeConceptsController,
    KnowledgeGovernanceController,
    KnowledgeAttachmentsController,
    KnowledgeTaxonomyController,
  ],
  providers: [
    KnowledgeStore,
    KnowledgeAudit,
    KnowledgeAccess,
    KnowledgeMapper,
    KnowledgeStewardship,
    KnowledgeTaxonomyStore,
    KnowledgeTaxonomyService,
    KnowledgeReviewRulesService,
    KnowledgeIndexingService,
    KnowledgeConversionService,
    KnowledgeResourcesService,
    KnowledgeVersionsService,
    KnowledgeReviewsService,
    KnowledgeConceptsService,
    KnowledgeConceptImportsService,
    KnowledgeIndexingListener,
    KnowledgeRelationshipStore,
    KnowledgeRelationshipsService,
    KnowledgeSchedulesService,
    {
      provide: SCHEDULE_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ScheduleOptions => ({
        pollIntervalMs: config.get('KNOWLEDGE_SCHEDULE_POLL_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
    KnowledgeAttachmentsService,
    KnowledgeFileSweeper,
    KnowledgePurge,
    {
      // Attachments in Loculus with Episteme's own token (files:manage).
      provide: AttachmentFiles,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): AttachmentFiles => {
        const url = config.get('LOCULUS_URL', { infer: true });
        return url
          ? new LoculusAttachmentFiles(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'files:manage',
              }),
            )
          : new UnconfiguredAttachmentFiles();
      },
    },
    {
      provide: FILE_SWEEP_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): FileSweepOptions => ({
        intervalMs: config.get('KNOWLEDGE_FILE_SWEEP_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
  ],
})
export class KnowledgeModule {}

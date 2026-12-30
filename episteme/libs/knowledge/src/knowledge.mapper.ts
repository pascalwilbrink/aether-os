import { Injectable } from '@nestjs/common';

import type {
  ApiTypes,
  KnowledgeResourceCreated,
  KnowledgeVersionCreated,
} from '@episteme/core';

import type { ConceptMatch } from './domain/index.js';
import type {
  KnowledgeAttachmentEntity,
  KnowledgeAuditEntity,
  KnowledgeCategoryEntity,
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeTypeSchemaEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import type { PublishedConcept } from './knowledge.store.js';

type KnowledgeResource = KnowledgeResourceCreated['resource'];
type KnowledgeVersion = KnowledgeVersionCreated['version'];

const iso = (date: Date | null): string | null =>
  date ? date.toISOString() : null;

/** Entities → API responses and event payloads (IDs only, no titles or content). */
@Injectable()
export class KnowledgeMapper {
  toResourceResponse(
    entity: KnowledgeResourceEntity,
    versions: ReadonlyMap<string, KnowledgeVersionEntity>,
  ): ApiTypes.KnowledgeResourceResponse {
    const summary = (id: string | null) => {
      const version = id ? versions.get(id) : undefined;
      return version ? this.toVersionSummary(version) : null;
    };
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      departmentId: entity.departmentId,
      knowledgeType: entity.knowledgeType,
      title: entity.title,
      description: entity.description,
      tags: entity.tags,
      categoryId: entity.categoryId,
      metadata: entity.metadata,
      status: entity.status,
      scopes: entity.scopes,
      stewards: entity.stewards,
      access: entity.access,
      publishedVersion: summary(entity.publishedVersionId),
      openVersion: summary(entity.openVersionId),
      latestVersionNumber: entity.latestVersionNumber,
      publishedAt: iso(entity.publishedAt),
      archivedAt: iso(entity.archivedAt),
      reviewIntervalDays: entity.reviewIntervalDays,
      reviewDueAt: iso(entity.reviewDueAt),
      lastReviewedAt: iso(entity.lastReviewedAt),
      expiresAt: iso(entity.expiresAt),
      supersededBy: entity.supersededBy,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toVersionSummary(
    entity: KnowledgeVersionEntity,
  ): ApiTypes.KnowledgeVersionSummary {
    return {
      id: entity.id,
      resourceId: entity.resourceId,
      number: entity.number,
      state: entity.state,
      checksum: entity.checksum,
      changeSummary: entity.changeSummary,
      basedOnVersionId: entity.basedOnVersionId,
      authoredBy: entity.authoredBy,
      revision: entity.revision,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      submittedAt: iso(entity.submittedAt),
      approvedAt: iso(entity.approvedAt),
      publishedAt: iso(entity.publishedAt),
      indexing:
        entity.indexingStatus && entity.indexingRequestedAt
          ? {
              status: entity.indexingStatus,
              itemId: entity.indexingItemId,
              chunkCount: entity.indexingChunkCount,
              error: entity.indexingError,
              requestedAt: entity.indexingRequestedAt.toISOString(),
              updatedAt: (
                entity.indexingUpdatedAt ?? entity.indexingRequestedAt
              ).toISOString(),
            }
          : null,
    };
  }

  toVersionResponse(
    entity: KnowledgeVersionEntity,
    attachments: readonly KnowledgeAttachmentEntity[],
  ): ApiTypes.KnowledgeVersionResponse {
    return {
      ...this.toVersionSummary(entity),
      content: entity.content,
      fields: entity.fields,
      attachments: attachments.map((attachment) =>
        this.toAttachment(attachment),
      ),
    };
  }

  toAttachment(
    entity: KnowledgeAttachmentEntity,
  ): ApiTypes.KnowledgeAttachment {
    return {
      id: entity.id,
      versionId: entity.versionId,
      fileId: entity.fileId,
      fileName: entity.fileName,
      contentType: entity.contentType,
      sizeBytes: entity.sizeBytes,
      sha256: entity.sha256,
      status: entity.status,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }

  toReviewResponse(
    entity: KnowledgeReviewEntity,
  ): ApiTypes.KnowledgeReviewResponse {
    return {
      id: entity.id,
      versionId: entity.versionId,
      round: entity.round,
      state: entity.state,
      checksum: entity.checksum,
      comment: entity.comment,
      requestedBy: entity.requestedBy,
      requestedAt: entity.requestedAt.toISOString(),
      closedAt: iso(entity.closedAt),
      approvalsRequired: entity.approvalsRequired,
      decisions: entity.decisions,
    };
  }

  toAuditEntry(entity: KnowledgeAuditEntity): ApiTypes.KnowledgeAuditEntry {
    return {
      id: entity.id,
      resourceId: entity.resourceId,
      versionId: entity.versionId,
      action: entity.action,
      actor: entity.actor,
      reason: entity.reason,
      changes: entity.changes,
      occurredAt: entity.occurredAt.toISOString(),
    };
  }

  toRelationship(
    entity: KnowledgeRelationshipEntity,
    direction: 'outgoing' | 'incoming',
    other: KnowledgeResourceEntity,
  ): ApiTypes.KnowledgeRelationship {
    return {
      id: entity.id,
      fromResourceId: entity.fromResourceId,
      toResourceId: entity.toResourceId,
      toVersionId: entity.toVersionId,
      type: entity.type,
      direction,
      other: this.toResourceReference(other),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }

  toResourceReference(
    resource: KnowledgeResourceEntity,
  ): ApiTypes.KnowledgeResourceReference {
    return {
      id: resource.id,
      title: resource.title,
      knowledgeType: resource.knowledgeType,
      status: resource.status,
      projectId: resource.projectId,
      departmentId: resource.departmentId,
    };
  }

  toRelationshipSnapshot(entity: KnowledgeRelationshipEntity) {
    return {
      id: entity.id,
      fromResourceId: entity.fromResourceId,
      toResourceId: entity.toResourceId,
      toVersionId: entity.toVersionId,
      type: entity.type,
    };
  }

  toResourceSnapshot(entity: KnowledgeResourceEntity): KnowledgeResource {
    return {
      id: entity.id,
      projectId: entity.projectId,
      departmentId: entity.departmentId,
      knowledgeType: entity.knowledgeType,
      status: entity.status,
      tags: entity.tags,
      categoryId: entity.categoryId,
      scopes: entity.scopes,
      access: entity.access,
      stewards: entity.stewards,
      publishedVersionId: entity.publishedVersionId,
      latestVersionNumber: entity.latestVersionNumber,
    };
  }

  toVersionSnapshot(entity: KnowledgeVersionEntity): KnowledgeVersion {
    return {
      id: entity.id,
      number: entity.number,
      state: entity.state,
      checksum: entity.checksum,
      basedOnVersionId: entity.basedOnVersionId,
    };
  }

  toConceptSummary(
    { resource, version }: PublishedConcept,
    match: ConceptMatch | null,
    appliesHere: boolean | null,
  ): ApiTypes.ConceptSummary {
    const fields = version.fields!;
    return {
      resourceId: resource.id,
      versionId: version.id,
      versionNumber: version.number,
      projectId: resource.projectId,
      departmentId: resource.departmentId,
      scopes: resource.scopes,
      prefLabel: fields.prefLabel,
      altLabels: fields.altLabels,
      definition: fields.definition,
      match,
      appliesHere,
      broaderIds: fields.broader,
    };
  }

  toConceptRef({ resource, version }: PublishedConcept): ApiTypes.ConceptRef {
    return {
      resourceId: resource.id,
      prefLabel: version.fields?.prefLabel ?? resource.title,
      definition: version.fields?.definition ?? '',
    };
  }

  toConceptResponse(
    concept: PublishedConcept,
    neighbours: {
      broader: ApiTypes.ConceptRef[];
      narrower: ApiTypes.ConceptRef[];
      related: ApiTypes.ConceptRef[];
    },
  ): ApiTypes.ConceptResponse {
    const fields = concept.version.fields!;
    return {
      ...this.toConceptSummary(concept, null, null),
      hiddenLabels: fields.hiddenLabels,
      examples: fields.examples,
      exactMatch: fields.exactMatch,
      closeMatch: fields.closeMatch,
      schemaRef: fields.schemaRef,
      ...neighbours,
    };
  }

  toCategory(
    entity: KnowledgeCategoryEntity,
    resourceCount: number,
  ): ApiTypes.KnowledgeCategory {
    return {
      id: entity.id,
      parentId: entity.parentId,
      name: entity.name,
      description: entity.description,
      resourceCount,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toTypeSchema(
    entity: KnowledgeTypeSchemaEntity,
  ): ApiTypes.KnowledgeTypeSchema {
    return {
      knowledgeType: entity.knowledgeType,
      fields: entity.fields,
      updatedBy: entity.updatedBy,
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toIndexingEntry(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
  ): ApiTypes.KnowledgeIndexingEntry {
    return {
      resource: {
        id: resource.id,
        title: resource.title,
        knowledgeType: resource.knowledgeType,
        status: resource.status,
        projectId: resource.projectId,
        departmentId: resource.departmentId,
      },
      versionId: version.id,
      versionNumber: version.number,
      indexing: this.toVersionSummary(version).indexing!,
    };
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import { Transactional, type ApiTypes } from '@episteme/core';

import { AttachmentFiles } from './attachment-files.js';
import { checksumOf } from './domain/index.js';
import type {
  KnowledgeAttachmentEntity,
  KnowledgeResourceEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import { assertMatches, KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import {
  attachmentNotReady,
  notADraft,
  tooManyAttachments,
  uploadIncomplete,
} from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeStore } from './knowledge.store.js';

/** At most this many attachments per version. */
export const MAX_ATTACHMENTS = 20;

/**
 * Files attached to a draft (episteme/CLAUDE.md, Content), kept in Loculus
 * as the organization's own files: declared (a signed upload), completed
 * once Loculus holds exactly what was declared, then `ready` and part of
 * the version's checksum. Loculus is called outside the transactions that
 * lock the draft; a declared file whose row then isn't written stays
 * pending in Loculus, which sweeps it.
 */
@Injectable()
export class KnowledgeAttachmentsService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly audit: KnowledgeAudit,
    private readonly access: KnowledgeAccess,
    private readonly files: AttachmentFiles,
    private readonly mapper: KnowledgeMapper,
  ) {}

  async create(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.KnowledgeAttachmentRequest,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeAttachmentCreated> {
    // Checked before Loculus is asked, then again under the lock.
    await this.loadDraft(organizationId, resourceId, versionId, ifMatch, false);
    const declared = await this.files.declare(organizationId, {
      fileName: request.fileName,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      sha256: request.sha256,
    });
    const attachment = await this.insert(
      organizationId,
      resourceId,
      versionId,
      request,
      declared.fileId,
      ifMatch,
    );
    return {
      attachment: this.mapper.toAttachment(attachment),
      upload: declared.upload,
    };
  }

  /** `ready` once Loculus holds exactly what was declared (idempotent). */
  async complete(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
  ): Promise<ApiTypes.KnowledgeAttachment> {
    const { version } = await this.loadDraft(
      organizationId,
      resourceId,
      versionId,
      undefined,
      false,
      true,
    );
    const attachment = await this.store.attachment(version.id, attachmentId);
    if (attachment.status === 'ready') {
      return this.mapper.toAttachment(attachment);
    }
    if (!(await this.files.complete(organizationId, attachment.fileId))) {
      throw uploadIncomplete();
    }
    return this.mapper.toAttachment(
      await this.markReady(organizationId, resourceId, versionId, attachmentId),
    );
  }

  /** Removes it from the draft; its file goes once nothing refers to it. */
  @Transactional()
  async remove(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
    ifMatch: string | undefined,
  ): Promise<void> {
    const { resource, version } = await this.loadDraft(
      organizationId,
      resourceId,
      versionId,
      ifMatch,
      true,
    );
    const attachment = await this.store.attachment(version.id, attachmentId);
    await this.store.deleteAttachment(attachment.id);
    await this.store.queueUnusedFiles([attachment]);
    const now = await this.changed(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'attachment_removed',
      actor: this.access.actor(),
      changes: {
        attachmentId: attachment.id,
        fileName: attachment.fileName,
        sha256: attachment.sha256,
      },
      at: now,
    });
  }

  async download(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
  ): Promise<ApiTypes.KnowledgeAttachmentDownload> {
    await this.access.assertOn(
      await this.store.resource(organizationId, resourceId),
      'read',
    );
    const version = await this.store.version(
      organizationId,
      resourceId,
      versionId,
    );
    const attachment = await this.store.attachment(version.id, attachmentId);
    if (attachment.status !== 'ready') throw attachmentNotReady();
    return this.files.download(organizationId, attachment.fileId);
  }

  @Transactional()
  private async insert(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.KnowledgeAttachmentRequest,
    fileId: string,
    ifMatch: string | undefined,
  ): Promise<KnowledgeAttachmentEntity> {
    const { resource, version } = await this.loadDraft(
      organizationId,
      resourceId,
      versionId,
      ifMatch,
      true,
    );
    const now = new Date();
    const attachment: KnowledgeAttachmentEntity = {
      id: uuidv7(),
      organizationId,
      resourceId,
      versionId,
      fileId,
      fileName: request.fileName,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      sha256: request.sha256,
      status: 'pending',
      createdBy: this.access.actor(),
      createdAt: now,
    };
    await this.store.insertAttachment(attachment);
    await this.changed(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'attachment_added',
      actor: attachment.createdBy,
      changes: {
        attachmentId: attachment.id,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        sha256: attachment.sha256,
      },
      at: now,
    });
    return attachment;
  }

  @Transactional()
  private async markReady(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
  ): Promise<KnowledgeAttachmentEntity> {
    const { resource, version } = await this.loadDraft(
      organizationId,
      resourceId,
      versionId,
      undefined,
      true,
      true,
    );
    const attachment = await this.store.attachment(version.id, attachmentId);
    if (attachment.status === 'ready') return attachment;
    attachment.status = 'ready';
    await this.store.saveAttachment(attachment);
    await this.changed(resource, version);
    return attachment;
  }

  /**
   * The draft and its resource, which the caller may edit; with `lock`
   * both are locked, and a new attachment (unless `existing`) must fit.
   */
  private async loadDraft(
    organizationId: string,
    resourceId: string,
    versionId: string,
    ifMatch: string | undefined,
    lock: boolean,
    existing = false,
  ): Promise<{
    resource: KnowledgeResourceEntity;
    version: KnowledgeVersionEntity;
  }> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      lock,
    );
    const version = lock
      ? await this.store.findVersionForUpdate(
          organizationId,
          resourceId,
          versionId,
        )
      : await this.store.version(organizationId, resourceId, versionId);
    if (!version) throw new NotFoundException(`Version ${versionId} not found`);
    await this.access.assertCanEdit(resource, version);
    if (ifMatch !== undefined) {
      assertMatches(ifMatch, version.revision, 'Version');
    }
    await this.access.assertWritable(resource);
    if (version.state !== 'draft') throw notADraft();
    if (!existing) {
      const count = (await this.store.attachmentsOf(version.id)).length;
      if (count >= MAX_ATTACHMENTS) throw tooManyAttachments(MAX_ATTACHMENTS);
    }
    return { resource, version };
  }

  /** The draft changed: a new revision, its checksum over the ready attachments. */
  private async changed(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
  ): Promise<Date> {
    const now = new Date();
    version.checksum = checksumOf(
      version.content,
      version.fields,
      await this.store.readyFiles(version.id),
    );
    version.revision += 1;
    version.updatedAt = now;
    resource.version += 1;
    resource.updatedAt = now;
    await this.store.saveVersion(version);
    await this.store.saveResource(resource);
    return now;
  }
}

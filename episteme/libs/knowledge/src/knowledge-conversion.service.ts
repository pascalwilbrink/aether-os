import { createHash } from 'node:crypto';

import { Injectable, NotFoundException } from '@nestjs/common';

import { Transactional, type ApiTypes } from '@episteme/core';

import {
  convertFormat,
  MAX_CONVERT_BYTES,
  toMarkdown,
  UnreadableFileError,
} from './attachment-conversion.js';
import { AttachmentFiles } from './attachment-files.js';
import { checksumOf } from './domain/index.js';
import { assertMatches, KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { storedContent } from './knowledge-resources.service.js';
import { KnowledgeVersionsService } from './knowledge-versions.service.js';
import {
  attachmentNotReady,
  fileTooLarge,
  notADraft,
  unreadableFile,
  unsupportedFormat,
} from './knowledge.errors.js';
import { KnowledgeStore } from './knowledge.store.js';

/**
 * Turning a draft's attachment into its Markdown (episteme/CLAUDE.md,
 * Content: imports convert to Markdown, the original kept as an
 * attachment). The file is read from Loculus outside the transaction; the
 * draft is then changed under its lock, checked again, redacted like any
 * content and audited as an edit (`version_edited`, naming the file).
 */
@Injectable()
export class KnowledgeConversionService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly audit: KnowledgeAudit,
    private readonly access: KnowledgeAccess,
    private readonly files: AttachmentFiles,
    private readonly versions: KnowledgeVersionsService,
  ) {}

  async convert(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
    request: ApiTypes.KnowledgeConvertRequest | undefined,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeVersionResponse> {
    const { attachment } = await this.check(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
      ifMatch,
      false,
    );
    const format = convertFormat(attachment.contentType, attachment.fileName);
    if (!format) throw unsupportedFormat(attachment.contentType);
    if (attachment.sizeBytes > MAX_CONVERT_BYTES) {
      throw fileTooLarge(MAX_CONVERT_BYTES);
    }
    const bytes = await this.files.read(
      organizationId,
      attachment.fileId,
      MAX_CONVERT_BYTES,
    );
    if (
      createHash('sha256').update(bytes).digest('hex') !== attachment.sha256
    ) {
      throw unreadableFile("it isn't the file that was attached");
    }
    let markdown: string;
    try {
      markdown = await toMarkdown(bytes, format);
    } catch (error) {
      if (error instanceof UnreadableFileError) {
        throw unreadableFile(error.message);
      }
      throw error;
    }
    return this.apply(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
      markdown,
      request?.mode ?? 'replace',
      ifMatch,
    );
  }

  @Transactional()
  private async apply(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
    markdown: string,
    mode: 'replace' | 'append',
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeVersionResponse> {
    const { resource, version, attachment } = await this.check(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
      ifMatch,
      true,
    );
    const content = storedContent(
      mode === 'append' && version.content.trim()
        ? `${version.content.trimEnd()}\n\n${markdown}`
        : markdown,
    );
    if (content === version.content) return this.versions.respond(version);
    const now = new Date();
    version.content = content;
    version.checksum = checksumOf(
      content,
      version.fields,
      await this.store.readyFiles(version.id),
    );
    version.revision += 1;
    version.updatedAt = now;
    resource.version += 1;
    resource.updatedAt = now;
    await this.store.saveVersion(version);
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'version_edited',
      actor: this.access.actor(),
      changes: {
        revision: { from: version.revision - 1, to: version.revision },
        convertedFrom: {
          attachmentId: attachment.id,
          fileName: attachment.fileName,
          sha256: attachment.sha256,
          mode,
        },
      },
      at: now,
    });
    return this.versions.respond(version);
  }

  /** A ready attachment of a draft the caller may edit; with `lock`, locked. */
  private async check(
    organizationId: string,
    resourceId: string,
    versionId: string,
    attachmentId: string,
    ifMatch: string | undefined,
    lock: boolean,
  ) {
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
    const attachment = await this.store.attachment(version.id, attachmentId);
    if (attachment.status !== 'ready') throw attachmentNotReady();
    return { resource, version, attachment };
  }
}

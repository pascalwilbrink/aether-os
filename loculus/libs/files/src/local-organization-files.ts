import { createReadStream } from 'node:fs';

import { Injectable } from '@nestjs/common';

import {
  OrganizationFiles,
  OrganizationFilesError,
  runAsPrincipal,
  type OrganizationFileToUpload,
  type Principal,
} from '@loculus/core';

import { FileTooLargeError } from './file.errors.js';
import { FilesService } from './files.service.js';

/** Loculus itself, keeping organization files (`files:manage`). */
const LOCULUS: Principal = {
  sub: 'loculus',
  subType: 'service',
  organizationId: null,
  organizationRoles: [],
  projectRoles: {},
  projectId: null,
  taskId: null,
  taskTreeId: null,
  agentId: null,
  agentVersionId: null,
  sessionId: null,
  agentIds: null,
  actor: null,
  scopes: ['files:manage'],
};

/**
 * Loculus's own part of an export (docs/export.md), kept among the
 * organization's files without calling itself: declared, uploaded to the
 * storage's signed `PUT` and completed, as any service would.
 */
@Injectable()
export class LocalOrganizationFiles extends OrganizationFiles {
  readonly configured = true;

  constructor(private readonly files: FilesService) {
    super();
  }

  upload(
    organizationId: string,
    file: OrganizationFileToUpload,
  ): Promise<string> {
    return runAsPrincipal(LOCULUS, async () => {
      let created: Awaited<ReturnType<FilesService['create']>>;
      try {
        created = await this.files.create(organizationId, null, {
          fileName: file.fileName,
          contentType: file.contentType,
          sizeBytes: file.sizeBytes,
          sha256: file.sha256,
        });
      } catch (error) {
        if (error instanceof FileTooLargeError) {
          throw new OrganizationFilesError(error.message, 'too-large');
        }
        throw error;
      }
      let answer: Response;
      try {
        answer = await fetch(created.upload.url, {
          method: 'PUT',
          headers: {
            ...created.upload.headers,
            'content-length': String(file.sizeBytes),
          },
          body: createReadStream(file.path) as unknown as BodyInit,
          duplex: 'half',
        } as RequestInit);
        await answer.arrayBuffer();
      } catch (error) {
        throw new OrganizationFilesError(
          `The storage didn't take the upload: ${String(error)}`,
          'unavailable',
        );
      }
      if (!answer.ok) {
        throw new OrganizationFilesError(
          `The storage answered ${answer.status} to the upload`,
          'unavailable',
        );
      }
      await this.files.complete(organizationId, null, created.file.id);
      return created.file.id;
    });
  }

  download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return runAsPrincipal(LOCULUS, async () => {
      const download = await this.files.download(organizationId, null, fileId);
      return { url: download.url, expiresAt: download.expiresAt };
    });
  }

  remove(organizationId: string, fileId: string): Promise<void> {
    return runAsPrincipal(LOCULUS, () =>
      this.files.delete(organizationId, null, fileId),
    );
  }
}

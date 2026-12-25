import { randomUUID } from 'node:crypto';

import {
  AttachmentFiles,
  type DeclaredFile,
  type FileToDeclare,
} from '@episteme/knowledge';

/** Loculus's organization files, in memory: a test marks a file uploaded. */
export class FakeAttachmentFiles extends AttachmentFiles {
  readonly declared = new Map<
    string,
    FileToDeclare & { organizationId: string }
  >();
  readonly uploaded = new Set<string>();
  readonly removed: string[] = [];
  failRemoving = false;

  declare(organizationId: string, file: FileToDeclare): Promise<DeclaredFile> {
    const fileId = randomUUID();
    this.declared.set(fileId, { ...file, organizationId });
    return Promise.resolve({
      fileId,
      upload: {
        url: `https://files.test/${fileId}`,
        method: 'PUT',
        headers: { 'content-type': file.contentType },
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    });
  }

  complete(_organizationId: string, fileId: string): Promise<boolean> {
    return Promise.resolve(this.uploaded.has(fileId));
  }

  download(
    _organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return Promise.resolve({
      url: `https://files.test/${fileId}/download`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
  }

  remove(_organizationId: string, fileId: string): Promise<void> {
    if (this.failRemoving) return Promise.reject(new Error('Loculus is down'));
    this.removed.push(fileId);
    return Promise.resolve();
  }
}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, type Repository } from 'typeorm';

import {
  OnDomainEvent,
  TENANT_EXPORT,
  type ExportFile,
  type TenantExportRun,
} from '@loculus/core';

import { FileEntity } from './file.entity.js';
import { ObjectStorage } from './object-storage.js';

/** Export parts among the organization's own files: never exported again. */
const EXPORT_PART = /^export-[0-9a-f-]{36}-/;
const PAGE = 500;

/**
 * The organization's files' bytes in its export (docs/export.md, step 3):
 * every completed file, its projects' and its own, beside the `files` table
 * Loculus's part already has. Krepis writes them into zips of at most 2 GiB,
 * `files/<projectId or organization>/<fileId>/<fileName>`, each with a
 * manifest of the files' IDs, sizes and SHA-256 (as read). Earlier exports'
 * parts are left out.
 */
@Injectable()
export class FileExport {
  constructor(
    @InjectRepository(FileEntity)
    private readonly files: Repository<FileEntity>,
    private readonly storage: ObjectStorage,
  ) {}

  @OnDomainEvent(TENANT_EXPORT)
  onExport(run: TenantExportRun): void {
    run.addFiles('files', this.exportFiles(run.organizationId));
  }

  /** The files, read a page at a time as the zips are written. */
  async *exportFiles(organizationId: string): AsyncIterable<ExportFile> {
    let after = '';
    for (;;) {
      const page = await this.files.find({
        where: {
          organizationId,
          status: 'available',
          ...(after ? { id: MoreThan(after) } : {}),
        },
        order: { id: 'ASC' },
        take: PAGE,
      });
      for (const file of page) {
        if (file.projectId === null && EXPORT_PART.test(file.fileName)) {
          continue;
        }
        yield {
          path: exportPath(file),
          sizeBytes: file.sizeBytes,
          open: () => this.storage.read(file.objectKey),
          describe: {
            fileId: file.id,
            projectId: file.projectId,
            fileName: file.fileName,
            contentType: file.contentType,
          },
        };
      }
      if (page.length < PAGE) return;
      after = page[page.length - 1].id;
    }
  }
}

/** Where a file goes in its zip: no separators or dots of its own in the name. */
export function exportPath(file: {
  id: string;
  projectId: string | null;
  fileName: string;
}): string {
  const name =
    file.fileName
      // Separators and control characters.
      .replace(/[\\/]/g, '_')
      .replace(/[^\P{Cc}]/gu, '_')
      .replace(/^\.+/, '_')
      .slice(0, 200) || 'file';
  return `files/${file.projectId ?? 'organization'}/${file.id}/${name}`;
}

import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import {
  exportPartName,
  OrganizationFiles,
  OrganizationFilesError,
  TenantExporter,
} from '@polis/core';

import {
  OrganizationExportsService,
  POLIS_PART,
} from './organization-exports.service.js';
import type { OrganizationExportEntity } from './organization-export.entity.js';

const BATCH = 10;
/** How long download links live. */
const DOWNLOAD_MINUTES = 15;

/**
 * The work of exports that talks to Loculus, outside any transaction
 * (docs/export.md): Polis's own part, the manifest once every part is in,
 * the files of stopped exports deleted, and the download links.
 */
@Injectable()
export class OrganizationExportWorker {
  private readonly logger = new Logger(OrganizationExportWorker.name);

  constructor(
    private readonly exports: OrganizationExportsService,
    private readonly exporter: TenantExporter,
    private readonly files: OrganizationFiles,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Everything due at `now`; how much was done. */
  async tick(now = new Date()): Promise<number> {
    let done = 0;
    for (let i = 0; i < BATCH; i++) {
      const entity = await this.exports.claimOwnPart(now);
      if (!entity) break;
      await this.writeOwnPart(entity);
      done++;
    }
    for (const entity of await this.exports.complete(BATCH)) {
      if (await this.writeManifest(entity)) done++;
    }
    done += await this.exports.expireDue(now, BATCH);
    for (const row of await this.exports.takeDeletions(now, 50)) {
      try {
        await this.files.remove(row.organizationId, row.fileId);
        await this.exports.deleted(row.fileId);
        done++;
      } catch (error) {
        this.logger.warn(
          `Couldn't delete export file ${row.fileId}: ${String(error)}`,
        );
        await this.exports.deletionFailed(row.fileId, now);
      }
    }
    return done;
  }

  /** The ready export's files with fresh signed URLs. */
  async download(organizationId: string, exportId: string) {
    const files = await this.exports.download(organizationId, exportId);
    try {
      const signed = await Promise.all(
        files.map(async (file) => ({
          file,
          link: await this.files.download(organizationId, file.fileId),
        })),
      );
      const [manifest, ...parts] = signed.map(({ file, link }) => ({
        service: file.service,
        fileName: file.fileName,
        sha256: file.sha256,
        sizeBytes: file.sizeBytes,
        url: link.url,
      }));
      const expiresAt =
        signed.map(({ link }) => link.expiresAt).sort()[0] ??
        new Date(Date.now() + DOWNLOAD_MINUTES * 60_000).toISOString();
      return { exportId, expiresAt, manifest, parts };
    } catch (error) {
      if (error instanceof OrganizationFilesError) {
        throw new ServiceUnavailableException(
          "Loculus can't sign the export's downloads right now",
        );
      }
      throw error;
    }
  }

  /** Polis's own rows of the organization, and its members as Atlas shows them. */
  private async writeOwnPart(entity: OrganizationExportEntity): Promise<void> {
    let part: Awaited<ReturnType<TenantExporter['write']>> | undefined;
    try {
      if (!this.files.configured) {
        await this.exports.ownPartFailed(entity.id, 'files-not-configured');
        return;
      }
      part = await this.exporter.write(
        entity.organizationId,
        { service: POLIS_PART, exportId: entity.id },
        [{ name: 'members', rows: this.members(entity.organizationId) }],
      );
      const fileName = exportPartName(entity.id, POLIS_PART);
      const fileId = await this.files.upload(entity.organizationId, {
        fileName,
        contentType: 'application/zip',
        path: part.path,
        sizeBytes: part.sizeBytes,
        sha256: part.sha256,
      });
      await this.exports.recordPart({
        exportId: entity.id,
        organizationId: entity.organizationId,
        service: POLIS_PART,
        fileId,
        fileName,
        sha256: part.sha256,
        sizeBytes: part.sizeBytes,
        tables: [
          ...part.tables.map(({ table, rows }) => ({ table, rows })),
          ...part.extras.map(({ name, rows }) => ({ table: name, rows })),
        ],
      });
    } catch (error) {
      if (error instanceof OrganizationFilesError && error.retryable) {
        // Loculus is down: the claim times out and it's tried again.
        this.logger.warn(`Export ${entity.id}: ${error.message}`);
        return;
      }
      this.logger.error(`Export ${entity.id}'s own part: ${String(error)}`);
      await this.exports.ownPartFailed(
        entity.id,
        error instanceof OrganizationFilesError && error.reason === 'too-large'
          ? 'too-large'
          : 'failed',
      );
    } finally {
      await part?.discard();
    }
  }

  /**
   * Memberships with the name and address Polis's copy of users has for
   * them (docs/export.md, Decisions 1); an erased account stays erased.
   */
  private async *members(organizationId: string): AsyncIterable<object> {
    const rows = (await this.dataSource.query(
      `SELECT m.id AS "membershipId", m.subject_type AS "subjectType",
              m.subject, m.roles, u.display_name AS "displayName",
              u.email, u.status AS "userStatus"
         FROM memberships m
         LEFT JOIN users u ON m.subject_type = 'user' AND u.id::text = m.subject
        WHERE m.organization_id = $1
        ORDER BY m.id`,
      [organizationId],
    )) as object[];
    yield* rows;
  }

  /** The export's own manifest, once every part is in: then `ready`. */
  private async writeManifest(
    entity: OrganizationExportEntity,
  ): Promise<boolean> {
    const parts = await this.exports.completedParts(entity.id);
    const organization = await this.dataSource.query(
      `SELECT slug FROM organizations WHERE id = $1`,
      [entity.organizationId],
    );
    const body = `${JSON.stringify(
      {
        format: 1,
        exportId: entity.id,
        organizationId: entity.organizationId,
        organizationSlug: (organization as { slug: string }[])[0]?.slug ?? null,
        requestedBy: entity.requestedBy,
        requestedAt: entity.requestedAt.toISOString(),
        parts: parts.map((part) => ({
          service: part.service,
          fileName: part.fileName,
          sha256: part.sha256,
          sizeBytes: part.sizeBytes,
          tables: part.tables,
          files: part.files.map(({ fileName, sha256, sizeBytes }) => ({
            fileName,
            sha256,
            sizeBytes,
          })),
          reportedAt: part.reportedAt?.toISOString() ?? null,
        })),
      },
      null,
      2,
    )}\n`;
    const bytes = Buffer.from(body, 'utf8');
    const dir = await mkdtemp(join(tmpdir(), 'aether-manifest-'));
    try {
      const path = join(dir, 'manifest.json');
      await writeFile(path, bytes);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const fileId = await this.files.upload(entity.organizationId, {
        fileName: `export-${entity.id}-manifest.json`,
        contentType: 'application/json',
        path,
        sizeBytes: bytes.byteLength,
        sha256,
      });
      return await this.exports.markReady(entity.id, {
        fileId,
        sha256,
        sizeBytes: bytes.byteLength,
      });
    } catch (error) {
      this.logger.warn(
        `Export ${entity.id}'s manifest wasn't kept: ${String(error)}`,
      );
      return false;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

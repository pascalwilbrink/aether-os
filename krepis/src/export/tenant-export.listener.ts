import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import type { DomainEvent } from '../event/domain-event.js';
import { DomainEvents } from '../event/domain-events.js';
import { EVENTS_OPTIONS, type EventsOptions } from '../event/events.options.js';
import { OnDomainEvent } from '../event/on-domain-event.js';
import {
  OrganizationFiles,
  OrganizationFilesError,
} from './organization-files.js';
import {
  TENANT_EXPORT,
  TENANT_EXPORT_COMPLETED,
  TENANT_EXPORT_FAILED,
  type OrganizationExportRequestedPayload,
  type TenantExportCompletedPayload,
  type TenantExportFailedPayload,
  type TenantExportRun,
} from './tenant-export.js';
import { TenantExporter, type ExportExtra } from './tenant-exporter.js';

/** The part's file name in Loculus: one per export and service. */
export const exportPartName = (exportId: string, service: string) =>
  `export-${exportId}-${service}.zip`;

/**
 * A service's part of an organization's export (docs/export.md): on
 * `organization-export.requested`, its own `TENANT_EXPORT` handlers add
 * what isn't rows, `TenantExporter` writes the part, it's kept in Loculus
 * as the organization's file, and `tenant-export.completed` tells Polis.
 * Loculus not answering fails the event, which is delivered again; a part
 * that can't be kept at all (no Loculus, too large) or can't be written is
 * `tenant-export.failed`, so the export fails at once rather than waiting.
 */
@Injectable()
export class TenantExportListener {
  private readonly logger = new Logger(TenantExportListener.name);

  constructor(
    private readonly exporter: TenantExporter,
    private readonly files: OrganizationFiles,
    private readonly events: DomainEvents,
    private readonly emitter: EventEmitter2,
    @Inject(EVENTS_OPTIONS) private readonly options: EventsOptions,
  ) {}

  @OnDomainEvent('polis.organization-export.requested')
  async onRequested(
    event: DomainEvent<OrganizationExportRequestedPayload>,
  ): Promise<void> {
    await this.exportPart(event.payload);
  }

  /** Exports this service's part and reports it; also for tests. */
  async exportPart(
    request: OrganizationExportRequestedPayload,
  ): Promise<TenantExportCompletedPayload | TenantExportFailedPayload> {
    const service = this.options.service;
    if (!this.files.configured) {
      return this.failed(request, 'files-not-configured');
    }
    const extras: ExportExtra[] = [];
    const run: TenantExportRun = {
      organizationId: request.organizationId,
      exportId: request.exportId,
      add: (name, rows) => extras.push({ name, rows }),
    };
    let fileName: string;
    let part: Awaited<ReturnType<TenantExporter['write']>>;
    try {
      await this.emitter.emitAsync(TENANT_EXPORT, run);
      part = await this.exporter.write(
        request.organizationId,
        { service, exportId: request.exportId },
        extras,
      );
    } catch (error) {
      this.logger.error(
        `Couldn't write the export ${request.exportId}: ${String(error)}`,
      );
      return this.failed(request, 'failed');
    }
    try {
      fileName = exportPartName(request.exportId, service);
      const fileId = await this.files.upload(request.organizationId, {
        fileName,
        contentType: 'application/zip',
        path: part.path,
        sizeBytes: part.sizeBytes,
        sha256: part.sha256,
      });
      const payload: TenantExportCompletedPayload = {
        exportId: request.exportId,
        organizationId: request.organizationId,
        service,
        fileId,
        fileName,
        sha256: part.sha256,
        sizeBytes: part.sizeBytes,
        tables: [
          ...part.tables.map(({ table, rows }) => ({ table, rows })),
          ...part.extras.map(({ name, rows }) => ({ table: name, rows })),
        ],
      };
      await this.events.emit({
        eventType: TENANT_EXPORT_COMPLETED,
        aggregateId: request.exportId,
        aggregateVersion: 1,
        organizationId: request.organizationId,
        payload,
      });
      this.logger.log(
        `Exported organization ${request.organizationId} (${part.sizeBytes} bytes)`,
      );
      return payload;
    } catch (error) {
      if (error instanceof OrganizationFilesError && !error.retryable) {
        return this.failed(
          request,
          error.reason === 'too-large' ? 'too-large' : 'failed',
        );
      }
      throw error;
    } finally {
      await part.discard();
    }
  }

  private async failed(
    request: OrganizationExportRequestedPayload,
    reason: string,
  ): Promise<TenantExportFailedPayload> {
    const payload: TenantExportFailedPayload = {
      exportId: request.exportId,
      organizationId: request.organizationId,
      service: this.options.service,
      reason,
    };
    await this.events.emit({
      eventType: TENANT_EXPORT_FAILED,
      aggregateId: request.exportId,
      aggregateVersion: 1,
      organizationId: request.organizationId,
      payload,
    });
    this.logger.warn(`The export ${request.exportId} failed here: ${reason}`);
    return payload;
  }
}

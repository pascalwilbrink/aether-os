import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Not,
  type Repository,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  EVENT_RECEIVED,
  findPage,
  mapPage,
  OnDomainEvent,
  PolisEvents,
  TENANT_EXPORT_COMPLETED,
  TENANT_EXPORT_FAILED,
  Transactional,
  type DomainEvent,
  type Page,
  type PageRequest,
  type ReceivedEvent,
  type TenantExportCompletedPayload,
  type TenantExportFailedPayload,
} from '@polis/core';

import { OrganizationEntity } from '../organization.entity.js';
import { OrganizationDeletedError } from '../organization.errors.js';
import { OrganizationExportFileDeletionEntity } from './organization-export-file-deletion.entity.js';
import { OrganizationExportPartEntity } from './organization-export-part.entity.js';
import {
  OrganizationExportEntity,
  type OrganizationExportStatus,
} from './organization-export.entity.js';
import {
  ExportInProgressError,
  ExportNotReadyError,
} from './organization-export.errors.js';
import type {
  OrganizationExportFileView,
  OrganizationExportView,
} from './organization-export.view.js';

export const ORGANIZATION_EXPORT_OPTIONS = Symbol(
  'ORGANIZATION_EXPORT_OPTIONS',
);

export interface OrganizationExportOptions {
  /** The services Polis waits for besides itself. */
  exportingServices: readonly string[];
  timeoutHours: number;
  retentionDays: number;
}

/** A part's size: its rows' zip and its file bytes' zips. */
const partBytes = (part: OrganizationExportPartEntity) =>
  (part.sizeBytes ?? 0) +
  part.files.reduce((sum, file) => sum + file.sizeBytes, 0);

/** Polis's own part's service name. */
export const POLIS_PART = 'polis';

const HOUR_MS = 60 * 60 * 1000;
/** A claim on Polis's own part older than this is taken over. */
const CLAIM_TIMEOUT_MS = HOUR_MS;

/** A file to delete from Loculus, the organization's. */
export interface ExportFileToDelete {
  organizationId: string;
  fileId: string;
}

/**
 * Exporting an organization's data (docs/export.md): an owner asks
 * (`organization-export.requested`), every exporting service writes its part
 * and reports (`tenant-export.*`), Polis writes its own and, once every part
 * is in, the manifest (`OrganizationExportWorker`): `ready`, downloadable
 * until it expires. A part that failed or never came fails the whole.
 */
@Injectable()
export class OrganizationExportsService {
  private readonly logger = new Logger(OrganizationExportsService.name);

  constructor(
    @InjectRepository(OrganizationExportEntity)
    private readonly exports: Repository<OrganizationExportEntity>,
    @InjectRepository(OrganizationExportPartEntity)
    private readonly parts: Repository<OrganizationExportPartEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    @InjectRepository(OrganizationExportFileDeletionEntity)
    private readonly deletions: Repository<OrganizationExportFileDeletionEntity>,
    private readonly events: PolisEvents,
    private readonly access: AccessControl,
    @Inject(ORGANIZATION_EXPORT_OPTIONS)
    private readonly options: OrganizationExportOptions,
  ) {}

  /** The services every export waits for, Polis first. */
  get services(): string[] {
    return [POLIS_PART, ...new Set(this.options.exportingServices)];
  }

  /**
   * A new export, or the one this key asked for already; owners who are
   * people, one running at a time, not for a deleted organization.
   */
  @Transactional()
  async request(
    organizationId: string,
    idempotencyKey: string,
    now = new Date(),
  ): Promise<{ view: OrganizationExportView; created: boolean }> {
    const caller = this.access.principal();
    if (caller.subType !== 'user') {
      throw new ForbiddenException('Only people export organizations');
    }
    const organization = await this.organizations.findOne({
      where: { id: organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!organization) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    if (organization.status === 'deleted') {
      throw new OrganizationDeletedError(organizationId);
    }
    const repeated = await this.exports.findOneBy({
      organizationId,
      idempotencyKey,
    });
    if (repeated) return { view: await this.view(repeated), created: false };
    if (await this.exports.existsBy({ organizationId, status: 'requested' })) {
      throw new ExportInProgressError(organizationId);
    }
    const entity = this.exports.create({
      id: uuidv7(),
      organizationId,
      status: 'requested',
      requestedBy: caller.sub,
      requestedAt: now,
      idempotencyKey,
      readyAt: null,
      failedAt: null,
      expiresAt: null,
      failureReason: null,
      manifestFileId: null,
      manifestSha256: null,
      manifestSizeBytes: null,
      updatedAt: now,
      version: 1,
    });
    await this.exports.insert(entity);
    await this.parts.insert(
      this.services.map((service) => ({
        exportId: entity.id,
        service,
        organizationId,
        status: 'pending' as const,
        fileId: null,
        fileName: null,
        sha256: null,
        sizeBytes: null,
        tables: [],
        files: [],
        reason: null,
        reportedAt: null,
        claimedAt: null,
      })),
    );
    await this.events.emit({
      eventType: 'organization-export.requested',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: {
        exportId: entity.id,
        organizationId,
        requestedBy: caller.sub,
      },
    });
    return { view: await this.view(entity), created: true };
  }

  async list(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<OrganizationExportView>> {
    const entities = await findPage(
      this.exports,
      { where: { organizationId }, sortBy: 'requestedAt', direction: 'DESC' },
      page,
    );
    const parts = await this.partsOf(entities.items.map((entity) => entity.id));
    return mapPage(entities, (entity) =>
      this.toView(entity, parts.get(entity.id) ?? []),
    );
  }

  async get(
    organizationId: string,
    exportId: string,
  ): Promise<OrganizationExportView> {
    return this.view(await this.load(organizationId, exportId));
  }

  /**
   * A ready export's files, for signed downloads, recorded as downloaded
   * (`organization-export.downloaded`); people only.
   */
  @Transactional()
  async download(
    organizationId: string,
    exportId: string,
  ): Promise<OrganizationExportFileView[]> {
    const caller = this.access.principal();
    if (caller.subType !== 'user') {
      throw new ForbiddenException('Only people download exports');
    }
    const entity = await this.load(organizationId, exportId);
    if (
      entity.status !== 'ready' ||
      entity.manifestFileId === null ||
      entity.manifestSha256 === null
    ) {
      throw new ExportNotReadyError(exportId);
    }
    const parts = await this.parts.find({
      where: { exportId, status: 'completed' },
      order: { service: 'ASC' },
    });
    await this.events.emit({
      eventType: 'organization-export.downloaded',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      payload: { exportId, organizationId, downloadedBy: caller.sub },
    });
    return [
      {
        service: null,
        fileId: entity.manifestFileId,
        fileName: `export-${exportId}-manifest.json`,
        sha256: entity.manifestSha256,
        sizeBytes: entity.manifestSizeBytes ?? 0,
      },
      ...parts.flatMap((part) => [
        {
          service: part.service,
          fileId: part.fileId!,
          fileName: part.fileName!,
          sha256: part.sha256!,
          sizeBytes: part.sizeBytes ?? 0,
        },
        ...part.files.map((file) => ({ service: part.service, ...file })),
      ]),
    ];
  }

  /** Every service's `tenant-export.*` (they arrive through the inbox). */
  @OnDomainEvent(EVENT_RECEIVED)
  async onEvent({ source, event }: ReceivedEvent): Promise<void> {
    if (event.eventType === TENANT_EXPORT_COMPLETED) {
      const payload = event.payload as TenantExportCompletedPayload;
      await this.recordPart({ ...payload, service: payload.service ?? source });
    } else if (event.eventType === TENANT_EXPORT_FAILED) {
      const payload = event.payload as TenantExportFailedPayload;
      await this.recordFailure(
        payload.exportId,
        payload.service ?? source,
        payload.reason,
      );
    }
  }

  /**
   * A service's part. The first one reported is kept; a later one with
   * another file (a redelivered request written again), or one for an
   * export no longer running, has its file deleted.
   */
  @Transactional()
  async recordPart(
    payload: TenantExportCompletedPayload,
    now = new Date(),
  ): Promise<void> {
    const strays = [
      payload.fileId,
      ...(payload.files ?? []).map((file) => file.fileId),
    ].map((fileId) => ({ organizationId: payload.organizationId, fileId }));
    const entity = await this.exports.findOne({
      where: { id: payload.exportId, organizationId: payload.organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) return;
    const part = await this.parts.findOneBy({
      exportId: entity.id,
      service: payload.service,
    });
    if (part?.status === 'completed') {
      if (part.fileId !== payload.fileId) await this.queueDeletion(strays, now);
      return;
    }
    if (entity.status !== 'requested') {
      await this.queueDeletion(strays, now);
      return;
    }
    await this.parts.save({
      exportId: entity.id,
      service: payload.service,
      organizationId: entity.organizationId,
      status: 'completed',
      fileId: payload.fileId,
      fileName: payload.fileName,
      sha256: payload.sha256,
      sizeBytes: payload.sizeBytes,
      tables: payload.tables,
      files: payload.files ?? [],
      reason: null,
      reportedAt: now,
      claimedAt: part?.claimedAt ?? null,
    });
  }

  /** A service couldn't write its part: the export fails. */
  @Transactional()
  async recordFailure(
    exportId: string,
    service: string,
    reason: string,
    now = new Date(),
  ): Promise<void> {
    const entity = await this.exports.findOne({
      where: { id: exportId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity || entity.status !== 'requested') return;
    await this.parts.save({
      exportId,
      service,
      organizationId: entity.organizationId,
      status: 'failed',
      reason,
      reportedAt: now,
    });
    await this.fail(entity, 'part-failed', [service], now);
  }

  /**
   * Claims Polis's own part of a running export to write it (or one whose
   * claim is old); null when there's none.
   */
  @Transactional()
  async claimOwnPart(now: Date): Promise<OrganizationExportEntity | null> {
    const part = await this.parts.findOne({
      where: [
        { service: POLIS_PART, status: 'pending', claimedAt: IsNull() },
        {
          service: POLIS_PART,
          status: 'pending',
          claimedAt: LessThan(new Date(now.getTime() - CLAIM_TIMEOUT_MS)),
        },
      ],
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    if (!part) return null;
    const entity = await this.exports.findOneBy({ id: part.exportId });
    if (!entity || entity.status !== 'requested') return null;
    part.claimedAt = now;
    await this.parts.save(part);
    return entity;
  }

  /** Exports whose every part is in and that have no manifest yet. */
  async complete(limit: number): Promise<OrganizationExportEntity[]> {
    return this.exports
      .createQueryBuilder('e')
      .where(`e.status = 'requested'`)
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM organization_export_parts p
                      WHERE p.export_id = e.id AND p.status <> 'completed')`,
      )
      .orderBy('e.requested_at', 'ASC')
      .limit(limit)
      .getMany();
  }

  async completedParts(exportId: string) {
    return this.parts.find({
      where: { exportId, status: 'completed' },
      order: { service: 'ASC' },
    });
  }

  /** The manifest is kept: `ready` until it expires. */
  @Transactional()
  async markReady(
    exportId: string,
    manifest: { fileId: string; sha256: string; sizeBytes: number },
    now = new Date(),
  ): Promise<boolean> {
    const entity = await this.exports.findOne({
      where: { id: exportId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) return false;
    if (entity.status !== 'requested' || entity.manifestFileId !== null) {
      // Another instance got there first, or the export stopped meanwhile.
      await this.queueDeletion(
        [{ organizationId: entity.organizationId, fileId: manifest.fileId }],
        now,
      );
      return false;
    }
    const parts = await this.completedParts(exportId);
    entity.status = 'ready';
    entity.readyAt = now;
    entity.expiresAt = new Date(
      now.getTime() + this.options.retentionDays * 24 * HOUR_MS,
    );
    entity.manifestFileId = manifest.fileId;
    entity.manifestSha256 = manifest.sha256;
    entity.manifestSizeBytes = manifest.sizeBytes;
    await this.save(entity, now);
    await this.events.emit({
      eventType: 'organization-export.ready',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        exportId: entity.id,
        organizationId: entity.organizationId,
        requestedBy: entity.requestedBy,
        sizeBytes:
          parts.reduce((sum, part) => sum + partBytes(part), 0) +
          manifest.sizeBytes,
        expiresAt: entity.expiresAt.toISOString(),
      },
    });
    this.logger.log(`Export ${entity.id} is ready`);
    return true;
  }

  /** Polis's own part couldn't be written: the export fails. */
  async ownPartFailed(exportId: string, reason: string): Promise<void> {
    await this.recordFailure(exportId, POLIS_PART, reason);
  }

  /**
   * Fails running exports older than the timeout (the services still
   * missing named) and expires ready ones past their time; how many.
   */
  @Transactional()
  async expireDue(now: Date, limit: number): Promise<number> {
    const timedOut = await this.exports.find({
      where: {
        status: 'requested',
        requestedAt: LessThanOrEqual(
          new Date(now.getTime() - this.options.timeoutHours * HOUR_MS),
        ),
      },
      take: limit,
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    for (const entity of timedOut) {
      const missing = await this.parts.find({
        where: { exportId: entity.id, status: Not('completed') },
      });
      for (const part of missing) {
        part.status = 'failed';
        part.reason = 'timed-out';
        part.reportedAt = now;
      }
      await this.parts.save(missing);
      await this.fail(
        entity,
        'timed-out',
        missing.map((part) => part.service),
        now,
      );
    }
    const expired = await this.exports.find({
      where: { status: 'ready', expiresAt: LessThanOrEqual(now) },
      take: limit,
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    for (const entity of expired) {
      await this.queueDeletion(await this.filesOf(entity), now);
      await this.stop(entity, 'expired', 'organization-export.expired', now);
    }
    return timedOut.length + expired.length;
  }

  /** Files due to be deleted from Loculus, at most `limit`, locked. */
  @Transactional()
  async takeDeletions(
    now: Date,
    limit: number,
  ): Promise<OrganizationExportFileDeletionEntity[]> {
    return this.deletions.find({
      where: { nextAttemptAt: LessThanOrEqual(now) },
      order: { nextAttemptAt: 'ASC' },
      take: limit,
    });
  }

  /** A queued file deleted (or gone already). */
  async deleted(fileId: string): Promise<void> {
    await this.deletions.delete({ fileId });
  }

  /** Loculus refused or didn't answer: later, backing off up to 6 hours. */
  async deletionFailed(fileId: string, now: Date): Promise<void> {
    const row = await this.deletions.findOneBy({ fileId });
    if (!row) return;
    row.attempts += 1;
    row.nextAttemptAt = new Date(
      now.getTime() + Math.min(6 * HOUR_MS, 60_000 * 2 ** row.attempts),
    );
    await this.deletions.save(row);
  }

  /**
   * A deleted organization's running and ready exports are cancelled; its
   * files go with Loculus's own purge.
   */
  @OnDomainEvent('polis.organization.deleted')
  async onOrganizationDeleted(
    event: DomainEvent<{ organizationId: string }>,
  ): Promise<void> {
    const now = new Date();
    const running = await this.exports.find({
      where: {
        organizationId: event.payload.organizationId,
        status: In(['requested', 'ready'] satisfies OrganizationExportStatus[]),
      },
      lock: { mode: 'pessimistic_write' },
    });
    for (const entity of running) {
      entity.failureReason = 'organization-deleted';
      await this.stop(
        entity,
        'cancelled',
        'organization-export.cancelled',
        now,
      );
    }
  }

  private async fail(
    entity: OrganizationExportEntity,
    reason: 'part-failed' | 'timed-out',
    services: string[],
    now: Date,
  ): Promise<void> {
    entity.status = 'failed';
    entity.failedAt = now;
    entity.failureReason = reason;
    await this.save(entity, now);
    await this.queueDeletion(await this.filesOf(entity), now);
    await this.events.emit({
      eventType: 'organization-export.failed',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: {
        exportId: entity.id,
        organizationId: entity.organizationId,
        requestedBy: entity.requestedBy,
        reason,
        services: [...services].sort(),
      },
    });
    this.logger.warn(
      `Export ${entity.id} failed: ${reason} (${services.join(', ')})`,
    );
  }

  private async stop(
    entity: OrganizationExportEntity,
    status: 'expired' | 'cancelled',
    eventType: 'organization-export.expired' | 'organization-export.cancelled',
    now: Date,
  ): Promise<void> {
    entity.status = status;
    await this.save(entity, now);
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      payload: { exportId: entity.id, organizationId: entity.organizationId },
    });
  }

  /** Its manifest's and completed parts' files. */
  private async filesOf(
    entity: OrganizationExportEntity,
  ): Promise<ExportFileToDelete[]> {
    const parts = await this.completedParts(entity.id);
    return [
      ...(entity.manifestFileId ? [entity.manifestFileId] : []),
      ...parts.flatMap((part) => [
        ...(part.fileId ? [part.fileId] : []),
        ...part.files.map((file) => file.fileId),
      ]),
    ].map((fileId) => ({ organizationId: entity.organizationId, fileId }));
  }

  private async queueDeletion(
    files: ExportFileToDelete[],
    now: Date,
  ): Promise<void> {
    if (files.length === 0) return;
    await this.deletions
      .createQueryBuilder()
      .insert()
      .values(
        files.map((file) => ({
          ...file,
          queuedAt: now,
          attempts: 0,
          nextAttemptAt: now,
        })),
      )
      .orIgnore()
      .execute();
  }

  private async load(
    organizationId: string,
    exportId: string,
  ): Promise<OrganizationExportEntity> {
    const entity = await this.exports.findOneBy({
      id: exportId,
      organizationId,
    });
    if (!entity) throw new NotFoundException(`Export ${exportId} not found`);
    return entity;
  }

  private async view(
    entity: OrganizationExportEntity,
  ): Promise<OrganizationExportView> {
    const parts = await this.partsOf([entity.id]);
    return this.toView(entity, parts.get(entity.id) ?? []);
  }

  private async partsOf(exportIds: string[]) {
    const byExport = new Map<string, OrganizationExportPartEntity[]>();
    if (exportIds.length === 0) return byExport;
    for (const part of await this.parts.find({
      where: { exportId: In(exportIds) },
      order: { service: 'ASC' },
    })) {
      byExport.set(part.exportId, [
        ...(byExport.get(part.exportId) ?? []),
        part,
      ]);
    }
    return byExport;
  }

  private toView(
    entity: OrganizationExportEntity,
    parts: OrganizationExportPartEntity[],
  ): OrganizationExportView {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      status: entity.status,
      requestedBy: entity.requestedBy,
      requestedAt: entity.requestedAt.toISOString(),
      readyAt: entity.readyAt?.toISOString() ?? null,
      failedAt: entity.failedAt?.toISOString() ?? null,
      expiresAt: entity.expiresAt?.toISOString() ?? null,
      failureReason: entity.failureReason,
      sizeBytes:
        parts.reduce((sum, part) => sum + partBytes(part), 0) +
        (entity.manifestSizeBytes ?? 0),
      parts: parts.map((part) => ({
        service: part.service,
        status: part.status,
        fileName: part.fileName,
        sha256: part.sha256,
        sizeBytes: part.sizeBytes,
        tables: part.tables,
        files: part.files.map(({ fileName, sha256, sizeBytes }) => ({
          fileName,
          sha256,
          sizeBytes,
        })),
        reason: part.reason,
        reportedAt: part.reportedAt?.toISOString() ?? null,
      })),
    };
  }

  private async save(entity: OrganizationExportEntity, now: Date) {
    entity.updatedAt = now;
    entity.version += 1;
    await this.exports.save(entity);
  }
}

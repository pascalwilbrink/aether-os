import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  assertIfMatch,
  findPage,
  isUniqueViolation,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@archeion/core';
import {
  checkPackage,
  packageArchive,
  type PackageCheck,
  type PackageFileInput,
  type PackageProblem,
  type StarterKitManifest,
} from '@archeion/packages';

import { CatalogItemEntity } from './catalog-item.entity.js';
import { CatalogPackages } from './catalog-packages.service.js';
import { CATALOG_KINDS, kindOfRef, type CatalogKind } from './catalog-kind.js';
import { CatalogVersionEntity } from './catalog-version.entity.js';
import {
  CatalogDraftExistsError,
  CatalogVersionNotDraftError,
  CatalogVersionTakenError,
  CatalogVersionTransitionError,
  packageProblems,
} from './catalog.errors.js';
import { CatalogMapper, type VersionResponse } from './catalog.mapper.js';
import { CatalogService, idField, versionIdField } from './catalog.service.js';
import {
  checkDependencies,
  highestSatisfying,
  highestVersion,
  type ResolveVersion,
} from './dependencies.js';
import { CatalogShareRecords } from './catalog-share-records.service.js';
import { isShared } from './shared-catalog.js';
import { nextVersionStatus } from './version-transitions.js';

export interface VersionFilters {
  status?: ApiTypes.VersionStatus;
  version?: string;
}

/** A checked package, zipped and kept in Loculus, before its version is recorded. */
interface StoredCheck {
  check: PackageCheck & { manifest: NonNullable<PackageCheck['manifest']> };
  fileId: string;
  sha256: string;
  sizeBytes: number;
}

/**
 * Templates' and starter kits' versions: a draft at a time, changed in
 * place, then published (any number at once) and deprecated. A package is
 * checked and stored in Loculus before the version's transaction, which
 * locks the item (`CatalogService.lockForChange`); a package whose
 * transaction fails is deleted again.
 */
@Injectable()
export class CatalogVersionsService {
  private readonly logger = new Logger(CatalogVersionsService.name);

  constructor(
    @InjectRepository(CatalogVersionEntity)
    private readonly versions: Repository<CatalogVersionEntity>,
    private readonly mapper: CatalogMapper,
    private readonly catalog: CatalogService,
    private readonly access: AccessControl,
    private readonly store: CatalogPackages,
    private readonly shares: CatalogShareRecords,
  ) {}

  /** Checks a package without keeping anything (`POST …/validations`). */
  validate(files: readonly PackageFileInput[]): ApiTypes.ValidationResponse {
    const check = checkPackage(files);
    return {
      valid: check.problems.length === 0,
      kind: check.kind,
      name: check.name,
      version: check.version,
      problems: check.problems,
    };
  }

  async create(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    files: readonly PackageFileInput[],
  ): Promise<VersionResponse> {
    const item = await this.catalog.assertExists(kind, organizationId, itemId);
    const check = this.checkFor(item, files);
    // Refused before anything is stored; checked again under the lock.
    await this.assertCanAdd(item, check.version as string, null);
    const stored = await this.storePackage(item, check);
    try {
      return await this.recordNew(kind, organizationId, itemId, stored);
    } catch (error) {
      await this.discard(organizationId, stored.fileId);
      throw error;
    }
  }

  async list(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    filters: VersionFilters,
    page: PageRequest,
  ): Promise<Page<VersionResponse>> {
    await this.catalog.assertExists(kind, organizationId, itemId);
    const where: Record<string, string> = { itemId };
    if (filters.status) where.status = filters.status;
    if (filters.version) where.version = filters.version;
    const entities = await findPage(
      this.versions,
      { where, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toVersionResponse(entity));
  }

  async findById(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    await this.catalog.assertExists(kind, organizationId, itemId);
    return this.mapper.toVersionResponse(await this.load(itemId, versionId));
  }

  /** Replaces a draft's package (its semantic version may change too). */
  async update(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
    files: readonly PackageFileInput[],
  ): Promise<VersionResponse> {
    const item = await this.catalog.assertExists(kind, organizationId, itemId);
    const draft = await this.load(itemId, versionId);
    assertIfMatch(draft.revision, `Version ${versionId}`);
    if (draft.status !== 'draft') {
      throw new CatalogVersionNotDraftError(draft.id, draft.status);
    }
    const check = this.checkFor(item, files);
    await this.assertCanAdd(item, check.version as string, draft.id);
    const stored = await this.storePackage(item, check);
    let previousFileId: string;
    let response: VersionResponse;
    try {
      ({ previousFileId, response } = await this.recordReplacement(
        kind,
        organizationId,
        itemId,
        versionId,
        stored,
      ));
    } catch (error) {
      await this.discard(organizationId, stored.fileId);
      throw error;
    }
    await this.discard(organizationId, previousFileId);
    return response;
  }

  /**
   * Publishes a draft: it never changes again. A starter kit's
   * dependencies must resolve (`DEPENDENCY_UNRESOLVED`) without coming
   * back to it (`DEPENDENCY_CYCLE`). The highest published version becomes
   * the item's latest and gives it its display name, description, category
   * and tags. Publishing a published version returns it unchanged.
   */
  @Transactional()
  async publish(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    const item = await this.catalog.lockForChange(kind, organizationId, itemId);
    const version = await this.load(itemId, versionId, true);
    assertIfMatch(version.revision, `Version ${versionId}`);
    const next = nextVersionStatus(version.status, 'publish');
    if (!next) {
      throw new CatalogVersionTransitionError(
        version.id,
        version.status,
        'published',
      );
    }
    if (next === version.status) return this.mapper.toVersionResponse(version);

    if (kind === 'starter_kit') {
      const { unresolved, cycles } = await checkDependencies(
        version.manifest as StarterKitManifest,
        this.resolver(organizationId),
      );
      if (unresolved.length > 0) {
        throw packageProblems(
          'DEPENDENCY_UNRESOLVED',
          `Some of ${item.name}@${version.version}'s dependencies have no published version.`,
          unresolved,
        );
      }
      if (cycles.length > 0) {
        throw packageProblems(
          'DEPENDENCY_CYCLE',
          `${item.name}@${version.version} would come back to itself.`,
          cycles,
        );
      }
    }

    const now = new Date();
    version.status = next;
    version.publishedAt = now;
    version.publishedBy = this.access.principal().sub;
    version.updatedAt = now;
    await this.versions.save(version);
    if (item.draftVersionId === version.id) item.draftVersionId = null;
    const shown = await this.refreshLatest(item);
    await this.catalog.recordChange(item);
    await this.catalog.emit(item, 'version-published', {
      [idField(kind)]: item.id,
      [versionIdField(kind)]: version.id,
      version: version.version,
      sha256: version.packageSha256,
    });
    if (shown) {
      await this.catalog.recordChange(item);
      await this.catalog.emit(item, 'updated', {
        [idField(kind)]: item.id,
        name: item.name,
      });
    }
    return this.mapper.toVersionResponse(version);
  }

  /**
   * Deprecates a published version: ranges no longer choose it (naming it
   * exactly still does). Deprecating a deprecated version returns it
   * unchanged.
   */
  @Transactional()
  async deprecate(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    const item = await this.catalog.lockForChange(kind, organizationId, itemId);
    const version = await this.load(itemId, versionId, true);
    assertIfMatch(version.revision, `Version ${versionId}`);
    const next = nextVersionStatus(version.status, 'deprecate');
    if (!next) {
      throw new CatalogVersionTransitionError(
        version.id,
        version.status,
        'deprecated',
      );
    }
    if (next === version.status) return this.mapper.toVersionResponse(version);
    const now = new Date();
    version.status = next;
    version.deprecatedAt = now;
    version.updatedAt = now;
    await this.versions.save(version);
    await this.refreshLatest(item, false);
    await this.catalog.recordChange(item);
    await this.catalog.emit(item, 'version-deprecated', {
      [idField(kind)]: item.id,
      [versionIdField(kind)]: version.id,
      version: version.version,
    });
    return this.mapper.toVersionResponse(version);
  }

  /** A signed download of the version's package. */
  async download(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
  ): Promise<ApiTypes.PackageDownload> {
    await this.catalog.assertExists(kind, organizationId, itemId);
    const version = await this.load(itemId, versionId);
    const { url, expiresAt } = await this.store.download(
      organizationId,
      version.packageFileId,
    );
    return {
      url,
      expiresAt,
      sizeBytes: version.packageSizeBytes,
      sha256: version.packageSha256,
    };
  }

  /** In its own transaction (`@Transactional` wraps the method, also for calls from this class). */
  @Transactional()
  private async recordNew(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    stored: StoredCheck,
  ): Promise<VersionResponse> {
    const item = await this.catalog.lockForChange(kind, organizationId, itemId);
    const semver = stored.check.manifest.metadata.version;
    await this.assertCanAdd(item, semver, null);
    const now = new Date();
    const entity = Object.assign(new CatalogVersionEntity(), {
      id: uuidv7(),
      itemId,
      organizationId,
      kind,
      version: semver,
      status: 'draft' as const,
      ...this.packageFields(stored),
      createdBy: this.access.principal().sub,
      createdAt: now,
      updatedAt: now,
      publishedBy: null,
      publishedAt: null,
      deprecatedAt: null,
    });
    try {
      await this.versions.save(entity);
    } catch (error) {
      // Can't happen while the item is locked; the constraints are the backstop.
      if (isUniqueViolation(error)) {
        throw new CatalogVersionTakenError(item.name, semver);
      }
      throw error;
    }
    item.draftVersionId = entity.id;
    await this.catalog.recordChange(item);
    await this.catalog.emit(item, 'version-created', {
      [idField(kind)]: item.id,
      [versionIdField(kind)]: entity.id,
      version: entity.version,
      sha256: entity.packageSha256,
    });
    return this.mapper.toVersionResponse(entity);
  }

  @Transactional()
  private async recordReplacement(
    kind: CatalogKind,
    organizationId: string,
    itemId: string,
    versionId: string,
    stored: StoredCheck,
  ): Promise<{ previousFileId: string; response: VersionResponse }> {
    const item = await this.catalog.lockForChange(kind, organizationId, itemId);
    const draft = await this.load(itemId, versionId, true);
    assertIfMatch(draft.revision, `Version ${versionId}`);
    if (draft.status !== 'draft') {
      throw new CatalogVersionNotDraftError(draft.id, draft.status);
    }
    const semver = stored.check.manifest.metadata.version;
    await this.assertCanAdd(item, semver, draft.id);
    const previousFileId = draft.packageFileId;
    Object.assign(draft, this.packageFields(stored), {
      version: semver,
      updatedAt: new Date(),
    });
    await this.versions.save(draft);
    await this.catalog.recordChange(item);
    await this.catalog.emit(item, 'version-updated', {
      [idField(kind)]: item.id,
      [versionIdField(kind)]: draft.id,
      version: draft.version,
      sha256: draft.packageSha256,
    });
    return { previousFileId, response: this.mapper.toVersionResponse(draft) };
  }

  private packageFields(stored: StoredCheck) {
    return {
      manifest: stored.check.manifest,
      parametersSchema: stored.check.parametersSchema ?? {},
      files: stored.check.files,
      packageFileId: stored.fileId,
      packageSha256: stored.sha256,
      packageSizeBytes: stored.sizeBytes,
    };
  }

  /** The package checked, and checked against the item it's for. */
  private checkFor(
    item: CatalogItemEntity,
    files: readonly PackageFileInput[],
  ): StoredCheck['check'] {
    const check = checkPackage(files);
    const problems: PackageProblem[] = [...check.problems];
    const info = CATALOG_KINDS[item.kind];
    if (check.kind && check.kind !== info.manifest) {
      problems.push({
        path: 'archeion.yaml#kind',
        message: `Must be ${info.manifest}: this is a ${info.label.toLowerCase()}.`,
      });
    }
    if (check.name && check.name !== item.name) {
      problems.push({
        path: 'archeion.yaml#metadata.name',
        message: `Must be ${item.name}, the ${info.label.toLowerCase()}'s name.`,
      });
    }
    if (check.manifest?.kind === 'Template') {
      const type = check.manifest.spec.files ? 'files' : 'resource';
      if (type !== item.type) {
        problems.push({
          path: 'archeion.yaml#spec',
          message: `This template renders ${item.type === 'files' ? 'files (spec.files)' : 'a resource (spec.resource)'}.`,
        });
      }
    }
    if (problems.length > 0 || !check.manifest) {
      throw packageProblems(
        'PACKAGE_INVALID',
        `The package has ${problems.length} problem${problems.length === 1 ? '' : 's'}.`,
        problems,
      );
    }
    return check as StoredCheck['check'];
  }

  /** No other version has this semantic version, and no other draft exists. */
  private async assertCanAdd(
    item: CatalogItemEntity,
    semver: string,
    draftId: string | null,
  ): Promise<void> {
    if (item.draftVersionId && item.draftVersionId !== draftId) {
      throw new CatalogDraftExistsError(item.name, item.draftVersionId);
    }
    const taken = await this.versions.findOneBy({
      itemId: item.id,
      version: semver,
    });
    if (taken && taken.id !== draftId) {
      throw new CatalogVersionTakenError(item.name, semver);
    }
  }

  private async storePackage(
    item: CatalogItemEntity,
    check: StoredCheck['check'],
  ): Promise<StoredCheck> {
    const archive = packageArchive(check);
    const { fileId } = await this.store.put(
      item.organizationId,
      `${item.name}-${check.manifest.metadata.version}.zip`,
      archive.zip,
      archive.sha256,
    );
    return {
      check,
      fileId,
      sha256: archive.sha256,
      sizeBytes: archive.sizeBytes,
    };
  }

  /** Deletes a package nothing refers to; a failure only leaves a file behind. */
  private async discard(organizationId: string, fileId: string): Promise<void> {
    try {
      await this.store.remove(organizationId, fileId);
    } catch (error) {
      this.logger.warn(
        `Package ${fileId} couldn't be deleted: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Sets the item's latest version to its highest published one; with
   * `show`, a new latest also gives the item its manifest's display name,
   * description, category and tags. Returns whether those changed.
   */
  private async refreshLatest(
    item: CatalogItemEntity,
    show = true,
  ): Promise<boolean> {
    const published = await this.versions.find({
      where: { itemId: item.id, status: 'published' },
      select: { id: true, version: true, manifest: true },
    });
    const highest = highestVersion(published.map((v) => v.version));
    const latest = published.find((v) => v.version === highest) ?? null;
    const changed = item.latestVersionId !== (latest?.id ?? null);
    item.latestVersionId = latest?.id ?? null;
    item.latestVersion = latest?.version ?? null;
    if (!show || !changed || !latest) return false;
    const { metadata } = latest.manifest;
    const shown = {
      displayName: metadata.displayName ?? item.name,
      description: metadata.description ?? '',
      category: metadata.category ?? null,
      tags: metadata.tags ?? [],
    };
    const different =
      shown.displayName !== item.displayName ||
      shown.description !== item.description ||
      shown.category !== item.category ||
      shown.tags.join('\n') !== item.tags.join('\n');
    Object.assign(item, shown);
    return different;
  }

  /**
   * A version of the organization's in any status, or a published or
   * deprecated one of the shared catalog or of an item another
   * organization shared with it and it accepted, with its item (composing
   * a version by ID); 404 otherwise.
   */
  async findInOrganization(
    organizationId: string,
    versionId: string,
  ): Promise<{ version: CatalogVersionEntity; item: CatalogItemEntity }> {
    const version = await this.versions.findOneBy({ id: versionId });
    const visible =
      version !== null &&
      (version.organizationId === organizationId ||
        (version.status !== 'draft' &&
          (isShared(version.organizationId) ||
            (await this.shares.isAccepted(version.itemId, organizationId)))));
    if (!version || !visible) {
      throw new NotFoundException(`Version ${versionId} not found`);
    }
    const item = await this.catalog.assertExists(
      version.kind,
      version.organizationId,
      version.itemId,
    );
    return { version, item };
  }

  /** A shared item's published and deprecated versions, newest first (another organization reading a share). */
  async listOffered(
    itemId: string,
    page: PageRequest,
  ): Promise<Page<VersionResponse>> {
    const entities = await findPage(
      this.versions,
      {
        where: { itemId, status: ['published', 'deprecated'] },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toVersionResponse(entity));
  }

  /** One of them; a draft, or another item's, is a 404. */
  async findOfferedById(
    itemId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    const version = await this.versions.findOneBy({
      id: versionId,
      itemId,
      status: In(['published', 'deprecated']),
    });
    if (!version) throw new NotFoundException(`Version ${versionId} not found`);
    return this.mapper.toVersionResponse(version);
  }

  /** An item's published and deprecated versions, which compositions choose from. */
  offered(itemId: string): Promise<CatalogVersionEntity[]> {
    return this.versions.find({
      where: { itemId, status: In(['published', 'deprecated']) },
    });
  }

  /** The catalog for resolving a starter kit's dependencies. */
  private resolver(organizationId: string): ResolveVersion {
    return async (refKind, name, range) => {
      const item = await this.catalog.findOffered(
        kindOfRef(refKind),
        organizationId,
        name,
      );
      if (!item) return null;
      const published = await this.versions.find({
        where: { itemId: item.id, status: 'published' },
        select: { id: true, version: true, manifest: true },
      });
      const version = highestSatisfying(
        published.map((v) => v.version),
        range,
      );
      const chosen = published.find((v) => v.version === version);
      if (!chosen) return null;
      return {
        versionId: chosen.id,
        version: chosen.version,
        manifest:
          chosen.manifest.kind === 'StarterKit' ? chosen.manifest : null,
      };
    };
  }

  /** Scoped to the item: anything else is a 404. */
  private async load(
    itemId: string,
    versionId: string,
    forUpdate = false,
  ): Promise<CatalogVersionEntity> {
    const entity = await this.versions.findOne({
      where: { id: versionId, itemId },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) throw new NotFoundException(`Version ${versionId} not found`);
    return entity;
  }
}

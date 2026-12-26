import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { PackageStore, type StoredPackage } from '@archeion/packages';

import { isShared } from './shared-catalog.js';
import { SharedPackageEntity } from './shared-package.entity.js';

/**
 * Where a version's package is kept: an organization's in Loculus
 * (`PackageStore`), the shared catalog's in Archeion's own database
 * (`shared_packages`).
 */
@Injectable()
export class CatalogPackages {
  constructor(
    private readonly store: PackageStore,
    @InjectRepository(SharedPackageEntity)
    private readonly shared: Repository<SharedPackageEntity>,
  ) {}

  async put(
    organizationId: string,
    fileName: string,
    zip: Uint8Array,
    sha256: string,
  ): Promise<StoredPackage> {
    if (!isShared(organizationId)) {
      return this.store.put(organizationId, fileName, zip, sha256);
    }
    const entity = Object.assign(new SharedPackageEntity(), {
      id: uuidv7(),
      fileName,
      sha256,
      sizeBytes: zip.byteLength,
      bytes: Buffer.from(zip),
      createdAt: new Date(),
    });
    await this.shared.insert(entity);
    return { fileId: entity.id };
  }

  async get(organizationId: string, fileId: string): Promise<Uint8Array> {
    if (!isShared(organizationId))
      return this.store.get(organizationId, fileId);
    const entity = await this.shared.findOneBy({ id: fileId });
    if (!entity) throw new NotFoundException(`Package ${fileId} not found`);
    return new Uint8Array(entity.bytes);
  }

  /** Shared packages have no signed download: the shared catalog is read through its versions. */
  download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    if (isShared(organizationId)) {
      throw new NotFoundException(`Package ${fileId} not found`);
    }
    return this.store.download(organizationId, fileId);
  }

  async remove(organizationId: string, fileId: string): Promise<void> {
    if (!isShared(organizationId)) {
      return this.store.remove(organizationId, fileId);
    }
    await this.shared.delete({ id: fileId });
  }
}

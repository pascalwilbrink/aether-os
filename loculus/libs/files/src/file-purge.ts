import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { OnDomainEvent, TENANT_PURGE, type TenantPurge } from '@loculus/core';

import { FileEntity } from './file.entity.js';
import { ObjectStorage } from './object-storage.js';

/**
 * A deleted organization's or project's stored objects (docs/deletion.md),
 * before Krepis's purge deletes the files' rows. Deleting an object that's
 * gone already is fine, so a purge run again goes through.
 */
@Injectable()
export class FilePurge {
  constructor(
    @InjectRepository(FileEntity)
    private readonly files: Repository<FileEntity>,
    private readonly storage: ObjectStorage,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    const files = await this.files.find({
      where:
        tenant.projectId === null
          ? { organizationId: tenant.organizationId }
          : { projectId: tenant.projectId },
      select: { id: true, objectKey: true },
    });
    for (const file of files) {
      await this.storage.delete(file.objectKey);
    }
  }
}

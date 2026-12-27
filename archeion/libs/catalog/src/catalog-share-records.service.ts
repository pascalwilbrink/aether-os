import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import type { CatalogKind } from './catalog-kind.js';
import { CatalogShareEntity } from './catalog-share.entity.js';

/**
 * Which other organizations' items an organization accepted: what
 * resolving names and composing by ID ask (`CatalogService.findOffered`,
 * `CatalogVersionsService.findInOrganization`). Apart from
 * `CatalogSharesService`, which needs those services itself.
 */
@Injectable()
export class CatalogShareRecords {
  constructor(
    @InjectRepository(CatalogShareEntity)
    private readonly shares: Repository<CatalogShareEntity>,
  ) {}

  /** The accepted share of that kind and name, or null (one at most). */
  acceptedByName(
    kind: CatalogKind,
    organizationId: string,
    name: string,
  ): Promise<CatalogShareEntity | null> {
    return this.shares.findOneBy({
      organizationId,
      kind,
      name,
      status: 'accepted',
    });
  }

  /** Whether the organization accepted the item. */
  async isAccepted(itemId: string, organizationId: string): Promise<boolean> {
    return this.shares.existsBy({
      itemId,
      organizationId,
      status: 'accepted',
    });
  }
}

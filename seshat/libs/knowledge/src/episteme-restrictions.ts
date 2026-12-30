import { Injectable, Logger, NotFoundException } from '@nestjs/common';

import { type ApiTypes, currentToken } from '@seshat/core';

import { EpistemeSource } from './episteme-source.js';

type ItemResponse = ApiTypes.KnowledgeItemResponse;

/**
 * Episteme's restricted resources (`../../../../episteme/CLAUDE.md`,
 * Restricted resources): an item holding one is returned only to whoever
 * Episteme says may read it, asked with the caller's own token, so Seshat
 * never returns more than Episteme would. Fails closed: when Episteme can't
 * answer, restricted items are left out (or a 404), never let through.
 * Everything else passes untouched, without a call.
 */
@Injectable()
export class EpistemeRestrictions {
  private readonly logger = new Logger(EpistemeRestrictions.name);

  constructor(private readonly source: EpistemeSource) {}

  /** The items the caller may read, in their order. */
  async filter<T extends ItemResponse>(
    organizationId: string,
    items: T[],
  ): Promise<T[]> {
    const restricted = [
      ...new Set(
        items.flatMap((item) => {
          const ref = item.source.episteme;
          return ref?.restricted ? [ref.resourceId] : [];
        }),
      ),
    ];
    if (restricted.length === 0) {
      return items;
    }
    const readable = new Set(await this.readable(organizationId, restricted));
    return items.filter((item) => {
      const ref = item.source.episteme;
      return !ref?.restricted || readable.has(ref.resourceId);
    });
  }

  /** The item, or a 404 as if it weren't there when the caller may not read it. */
  async assertReadable<T extends ItemResponse>(
    organizationId: string,
    item: T,
  ): Promise<T> {
    const [kept] = await this.filter(organizationId, [item]);
    if (!kept) {
      throw new NotFoundException(`Knowledge item ${item.id} not found`);
    }
    return kept;
  }

  private async readable(
    organizationId: string,
    resourceIds: string[],
  ): Promise<string[]> {
    const token = currentToken();
    if (!token) {
      return [];
    }
    try {
      return await this.source.readable(organizationId, resourceIds, token);
    } catch (error) {
      this.logger.warn(
        `Restricted Episteme knowledge left out: ${(error as Error).message}`,
      );
      return [];
    }
  }
}

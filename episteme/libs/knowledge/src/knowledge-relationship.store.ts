import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import { KnowledgeRelationshipEntity } from './entities/index.js';

type RelationshipType = ApiTypes.KnowledgeRelationshipType;

/** Relationships between resources in the database, for `KnowledgeRelationshipsService`. */
@Injectable()
export class KnowledgeRelationshipStore {
  constructor(
    @InjectRepository(KnowledgeRelationshipEntity)
    private readonly relationships: Repository<KnowledgeRelationshipEntity>,
  ) {}

  /** The resource's links, outgoing and/or incoming, newest first, at most `limit`. */
  of(
    resourceId: string,
    direction: 'outgoing' | 'incoming' | 'both',
    type: RelationshipType | undefined,
    limit: number,
  ): Promise<KnowledgeRelationshipEntity[]> {
    const query = this.relationships.createQueryBuilder('link');
    if (direction === 'outgoing') {
      query.where('link.from_resource_id = :resourceId', { resourceId });
    } else if (direction === 'incoming') {
      query.where('link.to_resource_id = :resourceId', { resourceId });
    } else {
      query.where(
        '(link.from_resource_id = :resourceId OR link.to_resource_id = :resourceId)',
        { resourceId },
      );
    }
    if (type) query.andWhere('link.type = :type', { type });
    return query
      .orderBy('link.created_at', 'DESC')
      .addOrderBy('link.id', 'DESC')
      .limit(limit)
      .getMany();
  }

  /** Links of these types to any of the resources. */
  to(
    resourceIds: readonly string[],
    types: readonly RelationshipType[],
  ): Promise<KnowledgeRelationshipEntity[]> {
    if (resourceIds.length === 0) return Promise.resolve([]);
    return this.relationships.find({
      where: { toResourceId: In([...resourceIds]), type: In([...types]) },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  find(
    fromResourceId: string,
    toResourceId: string,
    type: RelationshipType,
  ): Promise<KnowledgeRelationshipEntity | null> {
    return this.relationships.findOneBy({ fromResourceId, toResourceId, type });
  }

  /** 404 unless it's one of the resource's outgoing links. */
  async outgoing(
    resourceId: string,
    relationshipId: string,
  ): Promise<KnowledgeRelationshipEntity> {
    const link = await this.relationships.findOneBy({
      id: relationshipId,
      fromResourceId: resourceId,
    });
    if (!link) {
      throw new NotFoundException(`Relationship ${relationshipId} not found`);
    }
    return link;
  }

  /** Whether `from` already reaches `to` through links of this type. */
  async reaches(
    from: string,
    to: string,
    type: RelationshipType,
  ): Promise<boolean> {
    const rows: unknown[] = await this.relationships.query(
      `WITH RECURSIVE reach(id) AS (
         SELECT $1::uuid
         UNION
         SELECT link.to_resource_id
           FROM knowledge_relationships link
           JOIN reach ON link.from_resource_id = reach.id
          WHERE link.type = $3
       )
       SELECT 1 FROM reach WHERE id = $2::uuid LIMIT 1`,
      [from, to, type],
    );
    return rows.length > 0;
  }

  async insert(entity: KnowledgeRelationshipEntity): Promise<void> {
    await this.relationships.insert(entity);
  }

  async delete(id: string): Promise<void> {
    await this.relationships.delete({ id });
  }
}

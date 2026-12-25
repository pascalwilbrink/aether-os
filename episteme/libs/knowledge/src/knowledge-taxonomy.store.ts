import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import type { ApiTypes } from '@episteme/core';

import {
  KnowledgeCategoryEntity,
  KnowledgeResourceEntity,
  KnowledgeTypeSchemaEntity,
} from './entities/index.js';

/** The organization's taxonomy in the database: categories and metadata schemas. */
@Injectable()
export class KnowledgeTaxonomyStore {
  constructor(
    @InjectRepository(KnowledgeCategoryEntity)
    private readonly categories: Repository<KnowledgeCategoryEntity>,
    @InjectRepository(KnowledgeTypeSchemaEntity)
    private readonly schemas: Repository<KnowledgeTypeSchemaEntity>,
    @InjectRepository(KnowledgeResourceEntity)
    private readonly resources: Repository<KnowledgeResourceEntity>,
  ) {}

  /** Every category of the organization, parents before children, by name. */
  allCategories(organizationId: string): Promise<KnowledgeCategoryEntity[]> {
    return this.categories
      .createQueryBuilder('category')
      .where('category.organization_id = :organizationId', { organizationId })
      .orderBy('category.parent_id IS NULL', 'DESC')
      .addOrderBy('lower(category.name)', 'ASC')
      .addOrderBy('category.id', 'ASC')
      .limit(500)
      .getMany();
  }

  findCategory(
    organizationId: string,
    categoryId: string,
    lock = false,
  ): Promise<KnowledgeCategoryEntity | null> {
    return this.categories.findOne({
      where: { id: categoryId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  async category(
    organizationId: string,
    categoryId: string,
    lock = false,
  ): Promise<KnowledgeCategoryEntity> {
    const category = await this.findCategory(organizationId, categoryId, lock);
    if (!category) {
      throw new NotFoundException(`Category ${categoryId} not found`);
    }
    return category;
  }

  /** A sibling (same parent) with this name, ignoring case, other than `exceptId`. */
  async siblingNamed(
    organizationId: string,
    parentId: string | null,
    name: string,
    exceptId?: string,
  ): Promise<boolean> {
    const query = this.categories
      .createQueryBuilder('category')
      .where('category.organization_id = :organizationId', { organizationId })
      .andWhere('lower(category.name) = lower(:name)', { name });
    if (parentId) {
      query.andWhere('category.parent_id = :parentId', { parentId });
    } else {
      query.andWhere('category.parent_id IS NULL');
    }
    if (exceptId) query.andWhere('category.id <> :exceptId', { exceptId });
    return (await query.getCount()) > 0;
  }

  hasChildren(organizationId: string, categoryId: string): Promise<boolean> {
    return this.categories.exists({
      where: { organizationId, parentId: categoryId },
    });
  }

  /** Resources in it, archived ones included. */
  hasResources(organizationId: string, categoryId: string): Promise<boolean> {
    return this.resources.exists({ where: { organizationId, categoryId } });
  }

  /** Resources (not archived) per category of the organization. */
  async resourceCounts(organizationId: string): Promise<Map<string, number>> {
    const rows = await this.resources
      .createQueryBuilder('resource')
      .select('resource.category_id', 'categoryId')
      .addSelect('COUNT(*)::int', 'count')
      .where('resource.organization_id = :organizationId', { organizationId })
      .andWhere('resource.category_id IS NOT NULL')
      .andWhere(`resource.status <> 'archived'`)
      .groupBy('resource.category_id')
      .getRawMany<{ categoryId: string; count: number }>();
    return new Map(rows.map((row) => [row.categoryId, Number(row.count)]));
  }

  async insertCategory(entity: KnowledgeCategoryEntity): Promise<void> {
    await this.categories.insert(entity);
  }

  async saveCategory(entity: KnowledgeCategoryEntity): Promise<void> {
    await this.categories.save(entity);
  }

  async deleteCategory(id: string): Promise<void> {
    await this.categories.delete({ id });
  }

  allSchemas(organizationId: string): Promise<KnowledgeTypeSchemaEntity[]> {
    return this.schemas.find({
      where: { organizationId },
      order: { knowledgeType: 'ASC' },
    });
  }

  schema(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
    lock = false,
  ): Promise<KnowledgeTypeSchemaEntity | null> {
    return this.schemas.findOne({
      where: { organizationId, knowledgeType },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  async saveSchema(entity: KnowledgeTypeSchemaEntity): Promise<void> {
    await this.schemas.save(entity);
  }

  async deleteSchema(id: string): Promise<void> {
    await this.schemas.delete({ id });
  }
}

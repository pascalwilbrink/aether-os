import { Injectable } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  EpistemeEvents,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
} from '@episteme/core';

import {
  categoryName,
  checkMetadata,
  fieldProblems,
  normalizeFields,
  type Metadata,
  type Problem,
} from './domain/index.js';
import type {
  KnowledgeCategoryEntity,
  KnowledgeTypeSchemaEntity,
} from './entities/index.js';
import { assertMatches, KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeTaxonomyStore } from './knowledge-taxonomy.store.js';
import {
  categoryExists,
  categoryInUse,
  categoryTooDeep,
  unknownCategory,
} from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';

const ORGANIZATION = { projectId: null, departmentId: null };

/**
 * The organization's taxonomy (episteme/CLAUDE.md, Classification): a
 * category tree two levels deep and, per knowledge type, the metadata
 * fields its resources carry. Read by anyone in the organization (who
 * classifies resources), changed with `org:knowledge:govern`; every change
 * published (`knowledge-category.*`, `knowledge-type-schema.*`) for the
 * audit log.
 */
@Injectable()
export class KnowledgeTaxonomyService {
  constructor(
    private readonly store: KnowledgeTaxonomyStore,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
    private readonly mapper: KnowledgeMapper,
  ) {}

  // ---------- categories ----------

  async listCategories(
    organizationId: string,
  ): Promise<ApiTypes.KnowledgeCategoryList> {
    const [categories, counts] = await Promise.all([
      this.store.allCategories(organizationId),
      this.store.resourceCounts(organizationId),
    ]);
    return {
      items: categories.map((category) =>
        this.mapper.toCategory(category, counts.get(category.id) ?? 0),
      ),
    };
  }

  @Transactional()
  async createCategory(
    organizationId: string,
    request: ApiTypes.KnowledgeCategoryRequest,
  ): Promise<ApiTypes.KnowledgeCategory> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const name = this.checkName(request.name);
    const parentId = request.parentId ?? null;
    await this.checkParent(organizationId, parentId, null);
    if (await this.store.siblingNamed(organizationId, parentId, name)) {
      throw categoryExists(name);
    }
    const now = new Date();
    const category: KnowledgeCategoryEntity = {
      id: uuidv7(),
      organizationId,
      parentId,
      name,
      description: request.description?.trim() || null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    await this.unique(name, () => this.store.insertCategory(category));
    await this.emitCategory(category, 'knowledge-category.created');
    return this.mapper.toCategory(category, 0);
  }

  @Transactional()
  async updateCategory(
    organizationId: string,
    categoryId: string,
    request: ApiTypes.KnowledgeCategoryRequest,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeCategory> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const category = await this.store.category(
      organizationId,
      categoryId,
      true,
    );
    if (ifMatch !== undefined) {
      assertMatches(ifMatch, category.version, 'Category');
    }
    const name = this.checkName(request.name);
    const parentId = request.parentId ?? null;
    const description = request.description?.trim() || null;
    const counts = await this.store.resourceCounts(organizationId);
    const count = counts.get(category.id) ?? 0;
    if (
      name === category.name &&
      parentId === category.parentId &&
      description === category.description
    ) {
      return this.mapper.toCategory(category, count);
    }
    if (parentId !== category.parentId) {
      await this.checkParent(organizationId, parentId, category);
    }
    if (
      await this.store.siblingNamed(organizationId, parentId, name, category.id)
    ) {
      throw categoryExists(name);
    }
    Object.assign(category, {
      name,
      parentId,
      description,
      updatedAt: new Date(),
      version: category.version + 1,
    });
    await this.unique(name, () => this.store.saveCategory(category));
    await this.emitCategory(category, 'knowledge-category.updated');
    return this.mapper.toCategory(category, count);
  }

  @Transactional()
  async deleteCategory(
    organizationId: string,
    categoryId: string,
    ifMatch: string | undefined,
  ): Promise<void> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const category = await this.store.category(
      organizationId,
      categoryId,
      true,
    );
    if (ifMatch !== undefined) {
      assertMatches(ifMatch, category.version, 'Category');
    }
    if (await this.store.hasChildren(organizationId, categoryId)) {
      throw categoryInUse('categories under it');
    }
    if (await this.store.hasResources(organizationId, categoryId)) {
      throw categoryInUse('resources in it');
    }
    await this.store.deleteCategory(categoryId);
    category.version += 1;
    await this.emitCategory(category, 'knowledge-category.deleted');
  }

  /** `UNKNOWN_CATEGORY` unless it's null or one of the organization's categories. */
  async assertCategory(
    organizationId: string,
    categoryId: string | null,
  ): Promise<void> {
    if (
      categoryId &&
      !(await this.store.findCategory(organizationId, categoryId))
    ) {
      throw unknownCategory(categoryId);
    }
  }

  // ---------- metadata schemas ----------

  async listSchemas(
    organizationId: string,
  ): Promise<ApiTypes.KnowledgeTypeSchemaList> {
    const schemas = await this.store.allSchemas(organizationId);
    return { items: schemas.map((schema) => this.mapper.toTypeSchema(schema)) };
  }

  @Transactional()
  async setSchema(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
    request: ApiTypes.KnowledgeTypeSchemaRequest,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeTypeSchema> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const fields = normalizeFields(request.fields);
    this.throwProblems(fieldProblems(fields, request.fields));
    const existing = await this.store.schema(
      organizationId,
      knowledgeType,
      true,
    );
    if (ifMatch !== undefined) {
      assertMatches(ifMatch, existing?.version ?? 0, 'Schema');
    }
    if (
      existing &&
      JSON.stringify(existing.fields) === JSON.stringify(fields)
    ) {
      return this.mapper.toTypeSchema(existing);
    }
    const schema: KnowledgeTypeSchemaEntity = {
      id: existing?.id ?? uuidv7(),
      organizationId,
      knowledgeType,
      fields,
      updatedBy: this.access.actor(),
      updatedAt: new Date(),
      version: (existing?.version ?? 0) + 1,
    };
    await this.store.saveSchema(schema);
    await this.emitSchema(schema, 'knowledge-type-schema.updated');
    return this.mapper.toTypeSchema(schema);
  }

  @Transactional()
  async deleteSchema(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
  ): Promise<void> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const schema = await this.store.schema(organizationId, knowledgeType, true);
    if (!schema) return;
    await this.store.deleteSchema(schema.id);
    schema.version += 1;
    schema.fields = [];
    await this.emitSchema(schema, 'knowledge-type-schema.deleted');
  }

  /**
   * Metadata as stored for a resource of this type, checked against the
   * organization's schema for it (400, pointing at `/metadata/{key}`).
   */
  async checkMetadata(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
    metadata: Readonly<Record<string, unknown>>,
  ): Promise<Metadata> {
    const schema = await this.store.schema(organizationId, knowledgeType);
    const result = checkMetadata(schema?.fields ?? [], metadata);
    this.throwProblems(result.problems);
    return result.metadata;
  }

  private checkName(raw: string): string {
    const name = categoryName(raw);
    if (name.length === 0) {
      this.throwProblems([{ pointer: '/name', detail: 'A name is required.' }]);
    }
    return name;
  }

  /** The parent exists and is top-level; a category with children can't move under one. */
  private async checkParent(
    organizationId: string,
    parentId: string | null,
    moving: KnowledgeCategoryEntity | null,
  ): Promise<void> {
    if (!parentId) return;
    if (moving && parentId === moving.id) throw categoryTooDeep();
    const parent = await this.store.findCategory(organizationId, parentId);
    if (!parent) throw unknownCategory(parentId);
    if (parent.parentId) throw categoryTooDeep();
    if (moving && (await this.store.hasChildren(organizationId, moving.id))) {
      throw categoryTooDeep();
    }
  }

  /** A sibling named alike by a concurrent request: `CATEGORY_EXISTS`, not a 500. */
  private async unique(name: string, write: () => Promise<void>) {
    try {
      await write();
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string } | undefined)?.code === '23505'
      ) {
        throw categoryExists(name);
      }
      throw error;
    }
  }

  private throwProblems(problems: readonly Problem[]): void {
    if (problems.length === 0) return;
    throw new ValidationProblemException(
      problems.map((problem) => ({
        pointer: problem.pointer,
        parameter: null,
        code: 'INVALID' as const,
        detail: problem.detail,
      })),
    );
  }

  private emitCategory(
    category: KnowledgeCategoryEntity,
    eventType:
      | 'knowledge-category.created'
      | 'knowledge-category.updated'
      | 'knowledge-category.deleted',
  ) {
    return this.events.emit({
      eventType,
      aggregateId: category.id,
      aggregateVersion: category.version,
      organizationId: category.organizationId,
      projectId: null,
      payload: { category: { id: category.id, parentId: category.parentId } },
    });
  }

  private emitSchema(
    schema: KnowledgeTypeSchemaEntity,
    eventType:
      'knowledge-type-schema.updated' | 'knowledge-type-schema.deleted',
  ) {
    return this.events.emit({
      eventType,
      aggregateId: schema.id,
      aggregateVersion: schema.version,
      organizationId: schema.organizationId,
      projectId: null,
      payload: {
        knowledgeType: schema.knowledgeType,
        fieldKeys: schema.fields.map((field) => field.key),
      },
    });
  }
}

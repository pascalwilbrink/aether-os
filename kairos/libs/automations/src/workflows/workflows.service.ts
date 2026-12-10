import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  assertIfMatch,
  findPage,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@kairos/core';
import { AutomationAccounts, TenancyService } from '@kairos/tenancy';

import { definitionProblems, type WorkflowDefinition } from './definitions.js';
import { WorkflowVersionEntity } from './workflow-version.entity.js';
import { WorkflowEntity } from './workflow.entity.js';
import {
  WorkflowArchivedError,
  WorkflowNotPublishedError,
  WorkflowVersionNotDraftError,
} from './workflow.errors.js';
import { WorkflowMapper } from './workflow.mapper.js';

type Response = ApiTypes.WorkflowResponse;
type VersionResponse = ApiTypes.WorkflowVersionResponse;

/**
 * Workflows and their versions (docs/workflows.md): made, changed,
 * published and archived by the project's admins (`automation:manage`,
 * checked on the route), in a project that accepts writes (Polis). What
 * runs them is `WorkflowRunsService`.
 */
@Injectable()
export class WorkflowsService {
  constructor(
    @InjectRepository(WorkflowEntity)
    private readonly workflows: Repository<WorkflowEntity>,
    @InjectRepository(WorkflowVersionEntity)
    private readonly versions: Repository<WorkflowVersionEntity>,
    private readonly mapper: WorkflowMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly accounts: AutomationAccounts,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & { status?: ApiTypes.WorkflowStatus },
  ): Promise<Page<Response>> {
    const { status, ...page } = query;
    const entities = await findPage(
      this.workflows,
      {
        where: { organizationId, projectId, ...(status ? { status } : {}) },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<Response> {
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, workflowId),
    );
  }

  async create(
    organizationId: string,
    projectId: string,
    request: ApiTypes.WorkflowRequest,
  ): Promise<Response> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const entity = this.mapper.toEntity(
      { organizationId, projectId },
      request,
      this.access.principal().sub,
      new Date(),
    );
    await this.workflows.insert(entity);
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    projectId: string,
    workflowId: string,
    request: ApiTypes.WorkflowRequest,
  ): Promise<Response> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const entity = await this.loadForChange(
      organizationId,
      projectId,
      workflowId,
    );
    const description = request.description ?? '';
    if (entity.name !== request.name || entity.description !== description) {
      entity.name = request.name;
      entity.description = description;
      await this.touch(entity);
    }
    return this.mapper.toResponse(entity);
  }

  /**
   * Archives it, for good (allowed in a suspended organization or archived
   * project too); its own service account, if it has one, is disabled first
   * with the caller's token (outside a transaction, `If-Match` checked
   * before), as an automation's is.
   */
  async archive(
    organizationId: string,
    projectId: string,
    workflowId: string,
    callerToken: string,
  ): Promise<Response> {
    const found = await this.load(organizationId, projectId, workflowId);
    if (found.serviceAccountId && found.status !== 'archived') {
      assertIfMatch(found.version, `Workflow ${workflowId}`);
      await this.accounts.disable(
        callerToken,
        organizationId,
        found.serviceAccountId,
      );
    }
    return this.markArchived(organizationId, projectId, workflowId);
  }

  /**
   * Its own service account (docs/workflows.md, Starting by hand), made
   * with the caller's token on the first start that needs one: in Pistis,
   * organization `member` and project `editor` in Polis. Made outside a
   * transaction; two starts racing keep the first, and the other's is
   * disabled again.
   */
  async ownServiceAccount(
    organizationId: string,
    projectId: string,
    workflowId: string,
    callerToken: string,
  ): Promise<string> {
    const workflow = await this.load(organizationId, projectId, workflowId);
    if (workflow.serviceAccountId) return workflow.serviceAccountId;
    if (workflow.status === 'archived') {
      throw new WorkflowArchivedError(workflowId);
    }
    const made = await this.accounts.create(callerToken, {
      organizationId,
      projectId,
      owner: { kind: 'workflow', id: workflowId },
      name: workflow.name,
    });
    try {
      await this.workflows
        .createQueryBuilder()
        .update()
        .set({
          serviceAccountId: made,
          version: () => 'version + 1',
          updatedAt: new Date(),
        })
        .where('id = :workflowId AND service_account_id IS NULL', {
          workflowId,
        })
        .execute();
      const kept = (await this.workflows.findOneByOrFail({ id: workflowId }))
        .serviceAccountId!;
      if (kept !== made) {
        await this.accounts.disable(callerToken, organizationId, made);
      }
      return kept;
    } catch (error) {
      await this.accounts
        .disable(callerToken, organizationId, made)
        .catch(() => undefined);
      throw error;
    }
  }

  /**
   * Throws unless the workflow can be started by hand now: the project
   * accepts writes, it's not archived and has a published version (`409`).
   */
  async assertStartable(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<void> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const workflow = await this.load(organizationId, projectId, workflowId);
    if (workflow.status === 'archived') {
      throw new WorkflowArchivedError(workflowId);
    }
    if (!workflow.publishedVersionId) {
      throw new WorkflowNotPublishedError(workflowId);
    }
  }

  @Transactional()
  private async markArchived(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<Response> {
    const entity = await this.load(organizationId, projectId, workflowId, true);
    assertIfMatch(entity.version, `Workflow ${workflowId}`);
    if (entity.status !== 'archived') {
      entity.status = 'archived';
      await this.touch(entity);
    }
    return this.mapper.toResponse(entity);
  }

  async listVersions(
    organizationId: string,
    projectId: string,
    workflowId: string,
    page: PageRequest,
  ): Promise<Page<VersionResponse>> {
    await this.load(organizationId, projectId, workflowId);
    const entities = await findPage(
      this.versions,
      { where: { workflowId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toVersionResponse(entity));
  }

  async getVersion(
    organizationId: string,
    projectId: string,
    workflowId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    return this.mapper.toVersionResponse(
      await this.loadVersion(organizationId, projectId, workflowId, versionId),
    );
  }

  /** A draft with the next number, its definition checked. */
  @Transactional()
  async createVersion(
    organizationId: string,
    projectId: string,
    workflowId: string,
    request: ApiTypes.WorkflowVersionRequest,
  ): Promise<VersionResponse> {
    assertValid(definitionOf(request));
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const workflow = await this.load(
      organizationId,
      projectId,
      workflowId,
      true,
    );
    if (workflow.status === 'archived') {
      throw new WorkflowArchivedError(workflowId);
    }
    const now = new Date();
    workflow.latestVersion += 1;
    const entity = this.mapper.toVersionEntity(
      workflow,
      workflow.latestVersion,
      definitionOf(request),
      this.access.principal().sub,
      now,
    );
    await this.versions.insert(entity);
    await this.touch(workflow, now);
    return this.mapper.toVersionResponse(entity);
  }

  @Transactional()
  async updateVersion(
    organizationId: string,
    projectId: string,
    workflowId: string,
    versionId: string,
    request: ApiTypes.WorkflowVersionRequest,
  ): Promise<VersionResponse> {
    assertValid(definitionOf(request));
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const workflow = await this.loadForChange(
      organizationId,
      projectId,
      workflowId,
      false,
    );
    const entity = await this.loadVersion(
      organizationId,
      projectId,
      workflow.id,
      versionId,
      true,
    );
    assertIfMatch(entity.version, `Version ${versionId}`);
    if (entity.status !== 'draft') {
      throw new WorkflowVersionNotDraftError(versionId, entity.status);
    }
    entity.definition = definitionOf(request);
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.versions.save(entity);
    return this.mapper.toVersionResponse(entity);
  }

  /**
   * Publishes a draft (the published one again is a no-op); the version
   * published before is deprecated, and the workflow points at this one.
   */
  @Transactional()
  async publishVersion(
    organizationId: string,
    projectId: string,
    workflowId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    await this.tenancy.assertProjectAcceptsWrites(organizationId, projectId);
    const workflow = await this.loadForChange(
      organizationId,
      projectId,
      workflowId,
      false,
    );
    const entity = await this.loadVersion(
      organizationId,
      projectId,
      workflow.id,
      versionId,
      true,
    );
    assertIfMatch(entity.version, `Version ${versionId}`);
    if (entity.status === 'published') {
      return this.mapper.toVersionResponse(entity);
    }
    if (entity.status !== 'draft') {
      throw new WorkflowVersionNotDraftError(versionId, entity.status);
    }
    const now = new Date();
    if (workflow.publishedVersionId) {
      await this.versions
        .createQueryBuilder()
        .update()
        .set({
          status: 'deprecated',
          updatedAt: now,
          version: () => 'version + 1',
        })
        .where('id = :id', { id: workflow.publishedVersionId })
        .execute();
    }
    entity.status = 'published';
    entity.publishedAt = now;
    entity.updatedAt = now;
    entity.version += 1;
    await this.versions.save(entity);
    workflow.publishedVersionId = entity.id;
    await this.touch(workflow, now);
    return this.mapper.toVersionResponse(entity);
  }

  /**
   * Problems with starting a workflow from an automation (saved with
   * `action.workflow`), as JSON Pointers: it isn't in the project, or it's
   * archived.
   */
  async startProblems(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<{ pointer: string; detail: string }[]> {
    const workflow = await this.workflows.findOneBy({
      id: workflowId,
      organizationId,
      projectId,
    });
    const pointer = '/action/workflow/workflowId';
    if (!workflow) {
      return [{ pointer, detail: 'The project has no such workflow.' }];
    }
    if (workflow.status === 'archived') {
      return [{ pointer, detail: 'The workflow is archived.' }];
    }
    return [];
  }

  /**
   * What a run of the workflow would start with (`WorkflowRunsService`):
   * its published version, or why it can't start.
   */
  async startable(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<
    | { version: WorkflowVersionEntity }
    | { rejection: { code: string; message: string } }
  > {
    const workflow = await this.workflows.findOneBy({
      id: workflowId,
      organizationId,
      projectId,
    });
    if (!workflow) {
      return {
        rejection: {
          code: 'WORKFLOW_NOT_FOUND',
          message: `The project has no workflow ${workflowId}.`,
        },
      };
    }
    if (workflow.status === 'archived') {
      return {
        rejection: {
          code: 'WORKFLOW_ARCHIVED',
          message: `Workflow ${workflowId} is archived.`,
        },
      };
    }
    const version = workflow.publishedVersionId
      ? await this.versions.findOneBy({ id: workflow.publishedVersionId })
      : null;
    if (!version) {
      return {
        rejection: {
          code: 'WORKFLOW_NOT_PUBLISHED',
          message: `Workflow ${workflowId} has no published version.`,
        },
      };
    }
    return { version };
  }

  /** A version's definition, for a run that pinned it. */
  async definitionOf(versionId: string): Promise<WorkflowDefinition> {
    const version = await this.versions.findOneByOrFail({ id: versionId });
    return version.definition;
  }

  /** 404 unless the workflow is in that project (`WorkflowRunsService`). */
  async assertExists(
    organizationId: string,
    projectId: string,
    workflowId: string,
  ): Promise<void> {
    await this.load(organizationId, projectId, workflowId);
  }

  /** The workflow locked, its `If-Match` checked when asked, not archived. */
  private async loadForChange(
    organizationId: string,
    projectId: string,
    workflowId: string,
    checkIfMatch = true,
  ): Promise<WorkflowEntity> {
    const entity = await this.load(organizationId, projectId, workflowId, true);
    if (checkIfMatch) assertIfMatch(entity.version, `Workflow ${workflowId}`);
    if (entity.status === 'archived') {
      throw new WorkflowArchivedError(workflowId);
    }
    return entity;
  }

  private async touch(entity: WorkflowEntity, now = new Date()): Promise<void> {
    entity.version += 1;
    entity.updatedAt = now;
    await this.workflows.save(entity);
  }

  private async load(
    organizationId: string,
    projectId: string,
    workflowId: string,
    lock = false,
  ): Promise<WorkflowEntity> {
    const entity = await this.workflows.findOne({
      where: { id: workflowId, organizationId, projectId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Workflow ${workflowId} not found`);
    }
    return entity;
  }

  private async loadVersion(
    organizationId: string,
    projectId: string,
    workflowId: string,
    versionId: string,
    lock = false,
  ): Promise<WorkflowVersionEntity> {
    const entity = await this.versions.findOne({
      where: { id: versionId, workflowId, organizationId, projectId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Version ${versionId} not found`);
    }
    return entity;
  }
}

/** The request's definition: the schema allows no step without a value. */
function definitionOf(
  request: ApiTypes.WorkflowVersionRequest,
): WorkflowDefinition {
  return request.definition as WorkflowDefinition;
}

function assertValid(definition: WorkflowDefinition): void {
  const problems = definitionProblems(definition);
  if (problems.length > 0) {
    throw new ValidationProblemException(
      problems.map(({ pointer, detail }) => ({
        pointer,
        parameter: null,
        code: 'INVALID',
        detail,
      })),
    );
  }
}

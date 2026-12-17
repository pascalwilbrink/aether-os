import {
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  ErgonEvents,
  findPage,
  ifMatches,
  isUniqueViolation,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { WorkTemplateEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import {
  WorkTemplateArchivedError,
  WorkTemplateExistsError,
} from './work-item.errors.js';
import { WorkItemsService } from './work-items.service.js';
import { WorkTemplateMapper } from './work-template.mapper.js';

type Response = ApiTypes.WorkTemplateResponse;

/**
 * Work templates (ergon/CLAUDE.md, WorkTemplate): reusable definitions of a
 * kind of work, a project's (`work:*` there) or the organization's (every
 * member reads them, `org:work:write` manages them), and the work made from
 * them through the same services as `POST …/work-items` and
 * `POST …/assignments`, as the caller.
 */
@Injectable()
export class WorkTemplatesService {
  constructor(
    @InjectRepository(WorkTemplateEntity)
    private readonly templates: Repository<WorkTemplateEntity>,
    private readonly items: WorkItemsService,
    private readonly assignments: WorkAssignmentsService,
    private readonly access: WorkAccess,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkTemplateMapper,
  ) {}

  /** The organization's, or a project's own and the organization's; by name. */
  async list(
    organizationId: string,
    query: PageRequest & {
      projectId?: string;
      status?: ApiTypes.WorkTemplateStatus;
    },
  ): Promise<Page<Response>> {
    const { projectId, status, ...page } = query;
    if (projectId) {
      this.access.assertCan(projectId, 'read');
    }
    const entities = await findPage(
      this.templates,
      {
        where: {
          organizationId,
          scopeId: projectId ? [projectId, organizationId] : organizationId,
          status: status ?? 'active',
        },
        sortBy: 'name',
        direction: 'ASC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(organizationId: string, templateId: string): Promise<Response> {
    const entity = await this.find(organizationId, templateId);
    this.assertCan(entity, 'read');
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async create(
    organizationId: string,
    request: ApiTypes.WorkTemplateRequest,
  ): Promise<Response> {
    const projectId = request.projectId ?? null;
    this.access.assertCan(projectId, 'write');
    await this.access.assertAcceptsWrites({ organizationId, projectId });
    await this.check(organizationId, request.content);
    const entity = this.mapper.toEntity(
      organizationId,
      request,
      this.access.actor(),
      new Date(),
    );
    await this.saveNamed(entity, () => this.templates.insert(entity));
    await this.announce(entity, 'work-template.created');
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    templateId: string,
    request: ApiTypes.WorkTemplateUpdate,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const entity = await this.lock(organizationId, templateId, ifMatch);
    if (entity.status === 'archived') {
      throw new WorkTemplateArchivedError(entity.id);
    }
    await this.check(organizationId, request.content);
    Object.assign(entity, this.mapper.content(request), {
      updatedAt: new Date(),
      version: entity.version + 1,
    });
    await this.saveNamed(entity, () => this.templates.save(entity));
    await this.announce(entity, 'work-template.updated');
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async archive(organizationId: string, templateId: string): Promise<Response> {
    const entity = await this.lock(organizationId, templateId, undefined);
    if (entity.status !== 'archived') {
      Object.assign(entity, {
        status: 'archived',
        updatedAt: new Date(),
        version: entity.version + 1,
      });
      await this.templates.save(entity);
      await this.announce(entity, 'work-template.archived');
    }
    return this.mapper.toResponse(entity);
  }

  /**
   * The work the template describes: the work item, then each part as its
   * child, each with its default responsible; all or nothing.
   */
  @Transactional()
  async instantiate(
    organizationId: string,
    templateId: string,
    request: ApiTypes.WorkFromTemplateRequest,
  ): Promise<ApiTypes.WorkItemResponse> {
    const template = await this.find(organizationId, templateId);
    this.assertCan(template, 'read');
    if (template.status === 'archived') {
      throw new WorkTemplateArchivedError(template.id);
    }
    const parentId = request.parentId ?? null;
    let projectId = request.projectId;
    if (projectId === undefined && !parentId) {
      projectId = template.projectId;
    }
    if (
      template.projectId &&
      projectId !== undefined &&
      projectId !== template.projectId
    ) {
      throw new ValidationProblemException([
        {
          pointer: '/projectId',
          parameter: null,
          code: 'INVALID',
          detail: "A project's template makes work only in its project.",
        },
      ]);
    }
    const origin = { template: { id: template.id, version: template.version } };
    const reason = `From the template "${template.name}"`;
    const { content } = template;
    const main = await this.items.create(
      organizationId,
      this.mapper.workItemRequest(
        {
          ...content,
          title: request.title ?? content.title,
          description: request.description ?? content.description,
          priority: request.priority ?? content.priority,
        },
        request,
        { projectId, parentId },
      ),
      origin,
    );
    if (template.projectId && main.projectId !== template.projectId) {
      // A parent elsewhere put it in another project.
      throw new ValidationProblemException([
        {
          pointer: '/parentId',
          parameter: null,
          code: 'INVALID',
          detail: "A project's template makes work only in its project.",
        },
      ]);
    }
    await this.assignResponsible(organizationId, main.id, content, reason);
    for (const part of content.parts ?? []) {
      const child = await this.items.create(
        organizationId,
        this.mapper.workItemRequest(part, request, { parentId: main.id }),
        origin,
      );
      await this.assignResponsible(organizationId, child.id, part, reason);
    }
    return this.items.get(organizationId, main.id);
  }

  private async assignResponsible(
    organizationId: string,
    workItemId: string,
    part: ApiTypes.WorkTemplatePart,
    reason: string,
  ): Promise<void> {
    if (part.responsible) {
      await this.assignments.create(organizationId, workItemId, {
        assignee: part.responsible,
        role: 'responsible',
        reason,
      });
    }
  }

  /** Everyone responsible by default is one the organization has. */
  private async check(
    organizationId: string,
    content: ApiTypes.WorkTemplateContent,
  ): Promise<void> {
    if (content.responsible) {
      await this.assignments.assertAssignable(
        organizationId,
        content.responsible,
        '/content/responsible',
      );
    }
    for (const [index, part] of (content.parts ?? []).entries()) {
      if (part.responsible) {
        await this.assignments.assertAssignable(
          organizationId,
          part.responsible,
          `/content/parts/${index}/responsible`,
        );
      }
    }
  }

  /** The organization's are read by every member; a project's need its permission. */
  private assertCan(entity: WorkTemplateEntity, kind: 'read' | 'write'): void {
    if (!entity.projectId && kind === 'read') {
      return;
    }
    try {
      this.access.assertCan(entity.projectId, kind);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException(`Work template ${entity.id} not found`);
      }
      throw error;
    }
  }

  private async find(
    organizationId: string,
    templateId: string,
    lock = false,
  ): Promise<WorkTemplateEntity> {
    const entity = await this.templates.findOne({
      where: { id: templateId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Work template ${templateId} not found`);
    }
    return entity;
  }

  private async lock(
    organizationId: string,
    templateId: string,
    ifMatch: string | undefined,
  ): Promise<WorkTemplateEntity> {
    const entity = await this.find(organizationId, templateId, true);
    this.assertCan(entity, 'write');
    await this.access.assertAcceptsWrites(entity);
    if (ifMatch !== undefined && !ifMatches(ifMatch, entity.version)) {
      throw new PreconditionFailedException(
        `Work template ${entity.id} is at version ${entity.version}`,
      );
    }
    return entity;
  }

  private async saveNamed(
    entity: WorkTemplateEntity,
    save: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await save();
    } catch (error) {
      throw isUniqueViolation(error)
        ? new WorkTemplateExistsError(entity.name)
        : error;
    }
  }

  private async announce(
    entity: WorkTemplateEntity,
    eventType:
      | 'work-template.created'
      | 'work-template.updated'
      | 'work-template.archived',
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: this.mapper.toPayload(entity),
    });
  }
}

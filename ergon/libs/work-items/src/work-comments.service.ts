import {
  ForbiddenException,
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
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import {
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  type WorkItemEntity,
} from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkCommentMapper } from './work-comment.mapper.js';
import { CommentDeletedError } from './work-item.errors.js';
import { WorkItemStore } from './work-item.store.js';

type Response = ApiTypes.WorkCommentResponse;

/**
 * The discussion on a work item (ergon/CLAUDE.md, WorkComment): people and
 * agents comment with the work item's write permission, on work of any
 * status. Only the author edits a comment (its earlier text kept as a
 * revision); the author, or the organization's owners and admins
 * (`org:manage`), delete one, which erases its text and revisions and
 * leaves a tombstone. The activity records each change, never the text.
 */
@Injectable()
export class WorkCommentsService {
  constructor(
    @InjectRepository(WorkCommentEntity)
    private readonly comments: Repository<WorkCommentEntity>,
    @InjectRepository(WorkCommentRevisionEntity)
    private readonly revisions: Repository<WorkCommentRevisionEntity>,
    private readonly items: WorkItemStore,
    private readonly access: WorkAccess,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkCommentMapper,
  ) {}

  async list(
    organizationId: string,
    workItemId: string,
    page: PageRequest,
  ): Promise<Page<Response>> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const entities = await findPage(
      this.comments,
      {
        where: { organizationId, workItemId: item.id },
        sortBy: 'createdAt',
        direction: 'ASC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(
    organizationId: string,
    workItemId: string,
    commentId: string,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    return this.mapper.toResponse(await this.find(item, commentId));
  }

  async listRevisions(
    organizationId: string,
    workItemId: string,
    commentId: string,
  ): Promise<ApiTypes.WorkCommentRevisionList> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const comment = await this.find(item, commentId);
    const revisions = await this.revisions.find({
      where: { commentId: comment.id },
      order: { version: 'ASC' },
    });
    return {
      items: revisions.map((entity) => this.mapper.toRevisionResponse(entity)),
    };
  }

  @Transactional()
  async create(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkCommentRequest,
  ): Promise<Response> {
    const item = await this.writable(organizationId, workItemId);
    const author = this.access.actor();
    const now = new Date();
    const entity = this.mapper.toEntity(item, request.body, author, now);
    await this.comments.insert(entity);
    await this.announce(item, entity, 'work-comment.created', author, now);
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    workItemId: string,
    commentId: string,
    request: ApiTypes.WorkCommentRequest,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const item = await this.writable(organizationId, workItemId);
    const entity = await this.lock(item, commentId, ifMatch);
    const actor = this.access.actor();
    if (entity.author.sub !== actor.sub) {
      throw new ForbiddenException('Only its author can edit a comment');
    }
    if (entity.body === request.body) {
      return this.mapper.toResponse(entity);
    }
    await this.revisions.insert(this.mapper.toRevisionEntity(entity));
    const now = new Date();
    Object.assign(entity, {
      body: request.body,
      version: entity.version + 1,
      bodyWrittenAt: now,
      editedAt: now,
    });
    await this.comments.save(entity);
    await this.announce(item, entity, 'work-comment.updated', actor, now);
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async remove(
    organizationId: string,
    workItemId: string,
    commentId: string,
    ifMatch: string | undefined,
  ): Promise<void> {
    const item = await this.writable(organizationId, workItemId);
    const entity = await this.lock(item, commentId, ifMatch);
    const actor = this.access.actor();
    if (entity.author.sub !== actor.sub && !this.access.canModerate()) {
      throw new ForbiddenException(
        'Only its author, or an owner or admin, can delete a comment',
      );
    }
    await this.revisions.delete({ commentId: entity.id });
    const now = new Date();
    Object.assign(entity, {
      body: null,
      version: entity.version + 1,
      deletedAt: now,
      deletedBy: actor,
    });
    await this.comments.save(entity);
    await this.announce(item, entity, 'work-comment.deleted', actor, now);
  }

  private async writable(
    organizationId: string,
    workItemId: string,
  ): Promise<WorkItemEntity> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'write');
    await this.access.assertAcceptsWrites(item);
    return item;
  }

  private async find(
    item: WorkItemEntity,
    commentId: string,
    lock = false,
  ): Promise<WorkCommentEntity> {
    const entity = await this.comments.findOne({
      where: {
        id: commentId,
        organizationId: item.organizationId,
        workItemId: item.id,
      },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Comment ${commentId} not found`);
    }
    return entity;
  }

  /** The comment `FOR UPDATE`, at the version asked for and not deleted. */
  private async lock(
    item: WorkItemEntity,
    commentId: string,
    ifMatch: string | undefined,
  ): Promise<WorkCommentEntity> {
    const entity = await this.find(item, commentId, true);
    if (ifMatch !== undefined && !ifMatches(ifMatch, entity.version)) {
      throw new PreconditionFailedException(
        `Comment ${entity.id} is at version ${entity.version}`,
      );
    }
    if (entity.deletedAt) {
      throw new CommentDeletedError(entity.id);
    }
    return entity;
  }

  private async announce(
    item: WorkItemEntity,
    comment: WorkCommentEntity,
    eventType:
      'work-comment.created' | 'work-comment.updated' | 'work-comment.deleted',
    actor: ApiTypes.Actor,
    now: Date,
  ): Promise<void> {
    const kind = (
      {
        'work-comment.created': 'comment_added',
        'work-comment.updated': 'comment_edited',
        'work-comment.deleted': 'comment_deleted',
      } as const
    )[eventType];
    await this.activity.record(
      item,
      kind,
      actor,
      { commentId: comment.id },
      now,
    );
    await this.events.emit({
      eventType,
      aggregateId: comment.id,
      aggregateVersion: comment.version,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: {
        commentId: comment.id,
        workItemId: item.id,
        workItemTitle: item.title,
        authorSub: comment.author.sub,
      },
    });
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  ETag,
  RequirePermission,
  ZodSerializerDto,
} from '@ergon/core';

import {
  CommentParams,
  ListWorkCommentsQuery,
  WorkCommentPage,
  WorkCommentRequest,
  WorkCommentResponse,
  WorkCommentRevisionList,
} from './dto/work-comment.dto.js';
import { WorkItemParams } from './dto/work-item.dto.js';
import { WorkCommentsService } from './work-comments.service.js';

/** The discussion on a work item; `WorkAccess` checks its project. */
@Controller('organizations/:organizationId/work-items/:workItemId/comments')
export class WorkCommentsController {
  constructor(private readonly comments: WorkCommentsService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkCommentPage)
  list(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Query() query: ListWorkCommentsQuery,
  ) {
    return this.comments.list(organizationId, workItemId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkCommentResponse)
  @ETag()
  create(
    @Param() { organizationId, workItemId }: WorkItemParams,
    @Body() body: WorkCommentRequest,
  ) {
    return this.comments.create(organizationId, workItemId, body);
  }

  @Get(':commentId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkCommentResponse)
  @ETag()
  get(@Param() { organizationId, workItemId, commentId }: CommentParams) {
    return this.comments.get(organizationId, workItemId, commentId);
  }

  @Put(':commentId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkCommentResponse)
  @ETag()
  update(
    @Param() { organizationId, workItemId, commentId }: CommentParams,
    @Body() body: WorkCommentRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.comments.update(
      organizationId,
      workItemId,
      commentId,
      body,
      ifMatch,
    );
  }

  @Delete(':commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('org:read')
  async remove(
    @Param() { organizationId, workItemId, commentId }: CommentParams,
    @Headers('if-match') ifMatch?: string,
  ) {
    await this.comments.remove(organizationId, workItemId, commentId, ifMatch);
  }

  @Get(':commentId/revisions')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkCommentRevisionList)
  revisions(@Param() { organizationId, workItemId, commentId }: CommentParams) {
    return this.comments.listRevisions(organizationId, workItemId, commentId);
  }
}

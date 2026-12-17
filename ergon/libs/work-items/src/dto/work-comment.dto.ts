import {
  createZodDto,
  zGetWorkCommentPath,
  zListWorkCommentsQuery,
  zWorkCommentPage,
  zWorkCommentRequest,
  zWorkCommentResponse,
  zWorkCommentRevisionList,
} from '@ergon/core';

export class WorkCommentRequest extends createZodDto(zWorkCommentRequest) {}
export class WorkCommentResponse extends createZodDto(zWorkCommentResponse) {}
export class WorkCommentPage extends createZodDto(zWorkCommentPage) {}
export class WorkCommentRevisionList extends createZodDto(
  zWorkCommentRevisionList,
) {}
export class CommentParams extends createZodDto(zGetWorkCommentPath) {}
export class ListWorkCommentsQuery extends createZodDto(
  zListWorkCommentsQuery,
) {}

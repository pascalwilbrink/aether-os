import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A comment's text before an edit: what it said at `version`, written at
 * `createdAt`. Deleted with the comment's text.
 */
@Entity({ name: 'work_comment_revisions' })
@Index('ux_work_comment_revisions_comment_version', ['commentId', 'version'], {
  unique: true,
})
export class WorkCommentRevisionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  commentId: string;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}

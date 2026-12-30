import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ArtifactResponse } from './dto/artifact.response.js';
import {
  ArtifactEntity,
  type FileContent,
  type JsonContent,
  type PullRequestContent,
  type TaskPlanContent,
  type TextContent,
  type VerificationContent,
} from './artifact.entity.js';
import type {
  ArtifactSource,
  NewArtifact,
  NewPullRequest,
  NewVerification,
} from './artifacts.service.js';

@Injectable()
export class ArtifactMapper {
  /** A new `pending` artifact; its ID (UUIDv7) is generated here. */
  toEntity(
    source: ArtifactSource,
    input: NewArtifact | NewPullRequest | NewVerification,
    now: Date,
  ): ArtifactEntity {
    return Object.assign(new ArtifactEntity(), {
      id: uuidv7(),
      ...source,
      kind: input.kind,
      status: 'pending',
      primary: input.primary ?? false,
      revisionOf:
        input.kind === 'verification' ? null : (input.revisionOf ?? null),
      deliverableKey:
        input.kind === 'verification' ? null : (input.deliverableKey ?? null),
      title: input.title,
      metadata: input.metadata ?? {},
      approvalRequiredBy: [],
      review: null,
      body: bodyOf(input),
      createdAt: now,
      updatedAt: now,
      version: 1,
    } satisfies ArtifactEntity);
  }

  toResponse(entity: ArtifactEntity): ArtifactResponse {
    const base = {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      taskId: entity.taskId,
      executionId: entity.executionId,
      agentVersionId: entity.agentVersionId,
      status: entity.status,
      primary: entity.primary,
      revisionOf: entity.revisionOf,
      deliverableKey: entity.deliverableKey,
      title: entity.title,
      metadata: entity.metadata,
      approvalRequiredBy: entity.approvalRequiredBy,
      review: entity.review,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
    if (entity.kind === 'text') {
      const body = entity.body as TextContent;
      return {
        ...base,
        kind: 'text',
        format: body.format,
        content: body.content,
      };
    }
    if (entity.kind === 'pull_request') {
      const body = entity.body as PullRequestContent;
      return {
        ...base,
        kind: 'pull_request',
        linkId: body.linkId,
        repository: body.repository,
        branch: body.branch,
        baseBranch: body.baseBranch,
        headSha: body.headSha,
        description: body.description,
        pullRequest: body.pullRequest,
      };
    }
    if (entity.kind === 'file') {
      const body = entity.body as FileContent;
      return {
        ...base,
        kind: 'file',
        fileId: body.fileId,
        fileName: body.fileName,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        sha256: body.sha256,
      };
    }
    if (entity.kind === 'task_plan') {
      const body = entity.body as TaskPlanContent;
      return {
        ...base,
        kind: 'task_plan',
        summary: body.summary,
        entries: body.entries,
        outcomeEntryKey: body.outcomeEntryKey,
        milestones: body.milestones ?? [],
      };
    }
    if (entity.kind === 'verification') {
      const body = entity.body as VerificationContent;
      return {
        ...base,
        kind: 'verification',
        round: body.round,
        results: body.results,
      };
    }
    const body = entity.body as JsonContent;
    return {
      ...base,
      kind: 'json',
      schema: body.schema,
      content: body.content,
    };
  }
}

function bodyOf(
  input: NewArtifact | NewPullRequest | NewVerification,
):
  | TextContent
  | JsonContent
  | VerificationContent
  | PullRequestContent
  | FileContent
  | TaskPlanContent {
  switch (input.kind) {
    case 'file':
      return {
        fileId: input.fileId,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        sha256: input.sha256,
      };
    case 'pull_request':
      return {
        linkId: input.linkId,
        repository: input.repository,
        branch: input.branch,
        baseBranch: input.baseBranch,
        headSha: input.headSha,
        description: input.description,
        pullRequest: null,
      };
    case 'text':
      return { format: input.format, content: input.content };
    case 'json':
      return { schema: input.schema ?? null, content: input.content };
    case 'task_plan':
      return {
        summary: input.summary,
        entries: input.entries,
        outcomeEntryKey: input.outcomeEntryKey ?? null,
        ...(input.milestones?.length ? { milestones: input.milestones } : {}),
      };
    default:
      return { round: input.round, results: input.results };
  }
}

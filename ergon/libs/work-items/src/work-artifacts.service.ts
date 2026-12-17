import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  ErgonEvents,
  isUniqueViolation,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
} from '@ergon/core';

import {
  referenceProblems,
  taskArtifactTitle,
  toReference,
  type ArtifactReference,
} from './domain/index.js';
import {
  WorkArtifactEntity,
  WorkArtifactLinkEntity,
  type WorkItemEntity,
} from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkArtifactMapper } from './work-artifact.mapper.js';
import {
  ArtifactAlreadyLinkedError,
  ArtifactLimitError,
} from './work-item.errors.js';
import { WorkItemStore } from './work-item.store.js';

/** The most artifacts one work item can have. */
export const ARTIFACT_LIMIT = 200;

/**
 * What belongs to work (ergon/CLAUDE.md, WorkArtifact): artifacts described
 * by where they live, kept once per organization, and linked to work items
 * with a role. Ergon never holds or checks their content; a pull request's
 * or a Hephaestus artifact's state is kept from its owner's events.
 */
@Injectable()
export class WorkArtifactsService {
  constructor(
    @InjectRepository(WorkArtifactEntity)
    private readonly artifacts: Repository<WorkArtifactEntity>,
    @InjectRepository(WorkArtifactLinkEntity)
    private readonly links: Repository<WorkArtifactLinkEntity>,
    private readonly items: WorkItemStore,
    private readonly access: WorkAccess,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkArtifactMapper,
  ) {}

  async list(
    organizationId: string,
    workItemId: string,
  ): Promise<ApiTypes.WorkArtifactLinkList> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const links = await this.links.find({
      where: { organizationId, workItemId: item.id },
      order: { linkedAt: 'ASC', id: 'ASC' },
      take: ARTIFACT_LIMIT,
    });
    const artifacts = new Map(
      (
        await this.artifacts.find({
          where: { id: In(links.map((link) => link.artifactId)) },
        })
      ).map((artifact) => [artifact.id, artifact]),
    );
    return {
      items: links.map((link) =>
        this.mapper.toLinkResponse(link, artifacts.get(link.artifactId)!),
      ),
    };
  }

  @Transactional()
  async link(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkArtifactLinkRequest,
  ): Promise<ApiTypes.WorkArtifactLinkResponse> {
    const problems = referenceProblems(request);
    if (problems.length > 0) {
      throw new ValidationProblemException(
        problems.map(({ field, detail }) => ({
          pointer: `/${field}`,
          parameter: null,
          code: 'INVALID' as const,
          detail,
        })),
      );
    }
    // Locked, so two links at once can't pass the limit together.
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    await this.access.assertAcceptsWrites(item);
    const reference = toReference(request);
    const actor = this.access.actor();
    const { link, artifact } = await this.attach(
      item,
      reference,
      request.title ?? reference.defaultTitle,
      request.role,
      actor,
    );
    return this.mapper.toLinkResponse(link, artifact);
  }

  @Transactional()
  async unlink(
    organizationId: string,
    workItemId: string,
    linkId: string,
  ): Promise<void> {
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    await this.access.assertAcceptsWrites(item);
    const link = await this.links.findOne({
      where: { id: linkId, organizationId, workItemId: item.id },
    });
    if (!link) {
      throw new NotFoundException(`Artifact link ${linkId} not found`);
    }
    const artifact = await this.artifacts.findOneOrFail({
      where: { id: link.artifactId },
      lock: { mode: 'pessimistic_write' },
    });
    await this.links.delete({ id: link.id });
    if (
      (await this.links.count({ where: { artifactId: artifact.id } })) === 0
    ) {
      await this.artifacts.delete({ id: artifact.id });
    }
    await this.announce(item, link, artifact, 'unlinked', this.access.actor());
  }

  /**
   * A task's primary artifact, as Hephaestus announced it, linked to the
   * task's work item as an output by Ergon itself (no actor); once.
   */
  @Transactional()
  async linkTaskOutput(
    item: WorkItemEntity,
    output: {
      taskId: string;
      artifactId: string;
      kind: string;
      status: string;
      version: number;
    },
  ): Promise<void> {
    const reference = toReference({
      kind: 'task_artifact',
      taskId: output.taskId,
      artifactId: output.artifactId,
    });
    const { artifact } = await this.attach(
      item,
      reference,
      taskArtifactTitle(output.kind),
      'output',
      null,
      true,
    );
    await this.updateState(
      item.organizationId,
      artifact.externalKey,
      output.status,
      output.version,
    );
  }

  /**
   * The owner's latest state of an artifact (a pull request's, a Hephaestus
   * artifact's), unless a newer one was already recorded.
   */
  async updateState(
    organizationId: string,
    externalKey: string,
    state: string,
    version: number,
    url?: string,
  ): Promise<void> {
    await this.artifacts
      .createQueryBuilder()
      .update()
      .set({
        state,
        stateVersion: version,
        stateUpdatedAt: new Date(),
        ...(url ? { url } : {}),
      })
      .where('organization_id = :organizationId', { organizationId })
      .andWhere('external_key = :externalKey', { externalKey })
      .andWhere('(state_version IS NULL OR state_version < :version)', {
        version,
      })
      .execute();
  }

  /** The artifact (found or made) linked with the role; `quiet` ignores a link that exists. */
  private async attach(
    item: WorkItemEntity,
    reference: ArtifactReference,
    title: string,
    role: ApiTypes.WorkArtifactRole,
    actor: ApiTypes.Actor | null,
    quiet = false,
  ): Promise<{ link: WorkArtifactLinkEntity; artifact: WorkArtifactEntity }> {
    const now = new Date();
    await this.artifacts
      .createQueryBuilder()
      .insert()
      .values(
        this.mapper.toArtifactEntity(
          item.organizationId,
          reference,
          title,
          actor,
          now,
        ),
      )
      .orIgnore()
      .execute();
    const artifact = await this.artifacts.findOneOrFail({
      where: {
        organizationId: item.organizationId,
        externalKey: reference.externalKey,
      },
      lock: { mode: 'pessimistic_write' },
    });
    const existing = await this.links.findOne({
      where: { workItemId: item.id, artifactId: artifact.id, role },
    });
    if (existing) {
      if (quiet) return { link: existing, artifact };
      throw new ArtifactAlreadyLinkedError(role);
    }
    if (
      (await this.links.count({ where: { workItemId: item.id } })) >=
      ARTIFACT_LIMIT
    ) {
      throw new ArtifactLimitError(item.id, ARTIFACT_LIMIT);
    }
    const link = this.mapper.toLinkEntity(item, artifact, role, actor, now);
    try {
      await this.links.insert(link);
    } catch (error) {
      throw isUniqueViolation(error)
        ? new ArtifactAlreadyLinkedError(role)
        : error;
    }
    await this.announce(item, link, artifact, 'linked', actor, now);
    return { link, artifact };
  }

  private async announce(
    item: WorkItemEntity,
    link: WorkArtifactLinkEntity,
    artifact: WorkArtifactEntity,
    change: 'linked' | 'unlinked',
    actor: ApiTypes.Actor | null,
    now = new Date(),
  ): Promise<void> {
    const details = {
      linkId: link.id,
      workItemId: item.id,
      role: link.role,
      artifactId: artifact.id,
      kind: artifact.kind,
      title: artifact.title,
    };
    await this.activity.record(
      item,
      change === 'linked' ? 'artifact_linked' : 'artifact_unlinked',
      actor,
      {
        linkId: link.id,
        artifactId: artifact.id,
        kind: artifact.kind,
        role: link.role,
        title: artifact.title,
      },
      now,
    );
    await this.events.emit({
      eventType:
        change === 'linked' ? 'work-artifact.linked' : 'work-artifact.unlinked',
      aggregateId: link.id,
      aggregateVersion: change === 'linked' ? 1 : 2,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: details,
    });
  }
}

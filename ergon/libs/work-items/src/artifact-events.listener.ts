import { Injectable } from '@nestjs/common';

import {
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type HephaestusEvents,
  type ProxenosEvents,
} from '@ergon/core';

import { pullRequestKey } from './domain/index.js';
import { WorkArtifactsService } from './work-artifacts.service.js';
import { WorkExecutionsService } from './work-executions.service.js';

/**
 * Artifacts from their owners' events: a task's primary artifacts become
 * its work item's outputs, with Hephaestus's status; a pull request's state
 * comes from Proxenos. Each state is kept only when newer (the owner's
 * version).
 */
@Injectable()
export class ArtifactEventsListener {
  constructor(
    private readonly artifacts: WorkArtifactsService,
    private readonly executions: WorkExecutionsService,
  ) {}

  @OnDomainEvent('hephaestus.artifact.created')
  @Transactional()
  async onArtifactCreated(
    event: DomainEvent<HephaestusEvents.ArtifactCreated>,
  ): Promise<void> {
    const artifact = event.payload;
    if (!artifact.primary || !event.organizationId) return;
    const item = await this.executions.workItemOfTask(
      event.organizationId,
      artifact.taskId,
    );
    if (!item) return;
    await this.artifacts.linkTaskOutput(item, {
      taskId: artifact.taskId,
      artifactId: artifact.artifactId,
      kind: artifact.kind,
      status: artifact.status,
      version: event.aggregateVersion,
    });
  }

  @OnDomainEvent('hephaestus.artifact.status-changed')
  @Transactional()
  async onArtifactStatusChanged(
    event: DomainEvent<HephaestusEvents.ArtifactStatusChanged>,
  ): Promise<void> {
    if (!event.organizationId) return;
    await this.artifacts.updateState(
      event.organizationId,
      `hephaestus:${event.payload.artifactId}`,
      event.payload.to,
      event.aggregateVersion,
    );
  }

  @OnDomainEvent('proxenos.git.pull-request.updated')
  @Transactional()
  async onPullRequestUpdated(
    event: DomainEvent<ProxenosEvents.GitPullRequestUpdated>,
  ): Promise<void> {
    if (!event.organizationId) return;
    const pullRequest = event.payload;
    await this.artifacts.updateState(
      event.organizationId,
      pullRequestKey(pullRequest.repository, pullRequest.number),
      pullRequest.state,
      event.aggregateVersion,
      pullRequest.url,
    );
  }
}

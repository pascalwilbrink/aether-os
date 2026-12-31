import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { type AgentVersion, Transactional } from '@hephaestus/core';

import { AgentVersionEntity } from './agent-version.entity.js';
import { AgentVersionMapper } from './agent-version.mapper.js';

/**
 * Hephaestus's copy of Agora's agent versions: stored as Agora published
 * them (they never change), for tasks to pin and the runner to run.
 * `AgentsService` keeps them from Agora's events.
 */
@Injectable()
export class AgentVersionsService {
  constructor(
    @InjectRepository(AgentVersionEntity)
    private readonly versions: Repository<AgentVersionEntity>,
    private readonly mapper: AgentVersionMapper,
  ) {}

  /**
   * Whether the organization's agent has this version to pin (in the copy):
   * published or deprecated, or with `trials` a draft whose trial is open.
   */
  async pinnable(
    organizationId: string,
    agentId: string,
    versionId: string,
    trials: boolean,
  ): Promise<boolean | 'unknown'> {
    const entity = await this.versions.findOne({
      where: { id: versionId, agentId, organizationId },
      select: { id: true, status: true, trialOpen: true },
    });
    if (!entity) {
      return 'unknown';
    }
    return entity.status !== 'draft' || (trials && entity.trialOpen);
  }

  /** Whether the copy has this version, published (not deprecated, not a draft). */
  async isPublished(versionId: string): Promise<boolean> {
    return this.versions.existsBy({ id: versionId, status: 'published' });
  }

  /** A version of the organization's agent; 404 otherwise. */
  async findById(
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<AgentVersion> {
    const entity = await this.versions.findOneBy({
      id: versionId,
      agentId,
      organizationId,
    });
    if (!entity) {
      throw new NotFoundException(`Agent version ${versionId} not found`);
    }

    return this.mapper.toVersion(entity);
  }

  /**
   * Stores a version Agora published, with the status it has now in the
   * copy; one already stored keeps its row (a repeated or late event),
   * unless it's the draft of a trial: then it becomes the published version
   * (Agora's copy of it, with `publishedAt`), its trial over.
   */
  @Transactional()
  async store(
    version: AgentVersion,
    status: 'published' | 'deprecated',
  ): Promise<void> {
    const entity = this.mapper.fromAgora(version);
    entity.status = status;
    await this.versions
      .createQueryBuilder()
      .insert()
      .values(entity)
      .orIgnore()
      .execute();
    // Only a draft (a trial's) changes; a stored version never does.
    await this.versions.update(
      { id: version.id, status: 'draft' },
      { status, publishedAt: entity.publishedAt, trialOpen: false },
    );
  }

  /**
   * Stores a draft Agora opened as a trial, open (or closed, for an event
   * that arrived after a newer one); its trial opened again when it's
   * stored already. A version published since is left alone.
   */
  @Transactional()
  async storeTrial(version: AgentVersion, open: boolean): Promise<void> {
    const entity = this.mapper.fromAgora(version);
    entity.status = 'draft';
    entity.trialOpen = open;
    await this.versions
      .createQueryBuilder()
      .insert()
      .values(entity)
      .orIgnore()
      .execute();
    if (open) {
      await this.versions.update(
        { id: version.id, status: 'draft' },
        { trialOpen: true },
      );
    }
  }

  /** Closes a draft's trial: no new evaluation task pins it (those that did still run). */
  @Transactional()
  async closeTrial(versionId: string): Promise<void> {
    await this.versions.update(
      { id: versionId, status: 'draft' },
      { trialOpen: false },
    );
  }

  /** Marks a version deprecated (it stays runnable for the tasks that pinned it). */
  @Transactional()
  async deprecate(versionId: string): Promise<void> {
    await this.versions.update({ id: versionId }, { status: 'deprecated' });
  }
}

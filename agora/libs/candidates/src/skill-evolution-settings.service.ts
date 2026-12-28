import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { AccessControl, Transactional, type ApiTypes } from '@agora/core';
import { TenancyService } from '@agora/tenancy';

import { SkillCandidateInvalidError } from './candidates.errors.js';
import { SkillEvolutionSettingsEntity } from './skill-evolution-settings.entity.js';

/** An organization's settings, with the defaults filled in. */
export type ResolvedSettings = Omit<
  SkillEvolutionSettingsEntity,
  'updatedBy' | 'updatedAt'
> & { updatedBy: string | null; updatedAt: Date | null };

const DEFAULTS = {
  enabled: false,
  projectId: null,
  serviceAccountId: null,
  bar: 'no_regression' as const,
  repetitions: 1,
  maxEvaluationCostUsd: null,
  maxRevisions: 3,
  curatorTemplateId: null,
  extractFrom: [] as ApiTypes.SkillExtractionSignal[],
  maxExtractionsPerWeek: 3,
  strugglingBelow: 0.5,
  updatedBy: null,
  updatedAt: null,
};

/**
 * Skill evolution's settings per organization (`GET` / `PUT
 * …/settings/skill-evolution`; ../../../../docs/skill-evolution.md,
 * Settings): off until an owner or admin turns them on with a learning
 * project and the service account evaluations' tasks run as.
 */
@Injectable()
export class SkillEvolutionSettingsService {
  constructor(
    @InjectRepository(SkillEvolutionSettingsEntity)
    private readonly settings: Repository<SkillEvolutionSettingsEntity>,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
  ) {}

  async get(organizationId: string): Promise<ApiTypes.SkillEvolutionSettings> {
    return toResponse(await this.of(organizationId));
  }

  /** The settings, the organization's row locked while there is one (signals' weekly limit). */
  async lockOf(organizationId: string): Promise<ResolvedSettings> {
    const entity = await this.settings.findOne({
      where: { organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ?? { organizationId, ...DEFAULTS };
  }

  async of(organizationId: string): Promise<ResolvedSettings> {
    const entity = await this.settings.findOneBy({ organizationId });
    return entity ?? { organizationId, ...DEFAULTS };
  }

  @Transactional()
  async put(
    organizationId: string,
    dto: ApiTypes.SkillEvolutionSettingsRequest,
  ): Promise<ApiTypes.SkillEvolutionSettings> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    const projectId = dto.projectId ?? null;
    const serviceAccountId = dto.serviceAccountId ?? null;
    if (dto.enabled && (!projectId || !serviceAccountId)) {
      throw new SkillCandidateInvalidError(
        'Turning skill evolution on needs the learning project (projectId) and the service account its evaluations run as (serviceAccountId).',
      );
    }
    const entity = Object.assign(new SkillEvolutionSettingsEntity(), {
      organizationId,
      enabled: dto.enabled,
      projectId,
      serviceAccountId,
      bar: dto.bar ?? DEFAULTS.bar,
      repetitions: dto.repetitions ?? DEFAULTS.repetitions,
      maxEvaluationCostUsd: dto.maxEvaluationCostUsd ?? null,
      maxRevisions: dto.maxRevisions ?? DEFAULTS.maxRevisions,
      curatorTemplateId: dto.curatorTemplateId ?? null,
      extractFrom: [...new Set(dto.extractFrom ?? [])],
      maxExtractionsPerWeek:
        dto.maxExtractionsPerWeek ?? DEFAULTS.maxExtractionsPerWeek,
      strugglingBelow: dto.strugglingBelow ?? DEFAULTS.strugglingBelow,
      updatedBy: this.access.principal().sub,
      updatedAt: new Date(),
    } satisfies SkillEvolutionSettingsEntity);
    await this.settings.save(entity);
    return toResponse(entity);
  }
}

function toResponse(
  settings: ResolvedSettings,
): ApiTypes.SkillEvolutionSettings {
  return {
    enabled: settings.enabled,
    projectId: settings.projectId,
    serviceAccountId: settings.serviceAccountId,
    bar: settings.bar,
    repetitions: settings.repetitions,
    maxEvaluationCostUsd: settings.maxEvaluationCostUsd,
    maxRevisions: settings.maxRevisions,
    curatorTemplateId: settings.curatorTemplateId,
    extractFrom: settings.extractFrom,
    maxExtractionsPerWeek: settings.maxExtractionsPerWeek,
    strugglingBelow: settings.strugglingBelow,
    updatedBy: settings.updatedBy,
    updatedAt: settings.updatedAt?.toISOString() ?? null,
  };
}

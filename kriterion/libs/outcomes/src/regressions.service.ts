import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Transactional } from 'typeorm-transactional';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { KriterionEvents, type ApiTypes } from '@kriterion/core';

import {
  AgentVersionRegressionEntity,
  type RegressionMeasure,
} from './agent-version-regression.entity.js';

export interface DetectedRegression {
  organizationId: string;
  agentId: string;
  agentVersionId: string;
  previousAgentVersionId: string;
  measure: RegressionMeasure;
  version: { hits: number; count: number };
  previous: { hits: number; count: number };
  sameTemplates: boolean;
}

/** Regressions detected: recorded and announced once, read with a comparison. */
@Injectable()
export class RegressionsService {
  constructor(
    @InjectRepository(AgentVersionRegressionEntity)
    private readonly regressions: Repository<AgentVersionRegressionEntity>,
    private readonly events: KriterionEvents,
  ) {}

  /**
   * Records it unless the version's regression on this measure already is,
   * and announces it in the same transaction; whether it was new.
   */
  @Transactional()
  async record(regression: DetectedRegression): Promise<boolean> {
    const id = uuidv7();
    const result = await this.regressions
      .createQueryBuilder()
      .insert()
      .values({
        id,
        organizationId: regression.organizationId,
        agentId: regression.agentId,
        agentVersionId: regression.agentVersionId,
        previousAgentVersionId: regression.previousAgentVersionId,
        measure: regression.measure,
        hits: regression.version.hits,
        count: regression.version.count,
        previousHits: regression.previous.hits,
        previousCount: regression.previous.count,
        sameTemplates: regression.sameTemplates,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    if ((result.raw as unknown[]).length === 0) return false;
    await this.events.emit({
      eventType: 'agent-version.regression-detected',
      aggregateId: id,
      aggregateVersion: 1,
      organizationId: regression.organizationId,
      projectId: null,
      payload: {
        regressionId: id,
        agentId: regression.agentId,
        agentVersionId: regression.agentVersionId,
        previousAgentVersionId: regression.previousAgentVersionId,
        measure: regression.measure,
        version: regression.version,
        previous: regression.previous,
        sameTemplates: regression.sameTemplates,
      },
    });
    return true;
  }

  /** A version's regressions, oldest first. */
  async ofVersion(
    organizationId: string,
    agentVersionId: string,
  ): Promise<ApiTypes.AgentVersionRegression[]> {
    const rows = await this.regressions.find({
      where: { organizationId, agentVersionId },
      order: { detectedAt: 'ASC' },
    });
    return rows.map((row) => ({
      id: row.id,
      measure: row.measure,
      previousAgentVersionId: row.previousAgentVersionId,
      version: { hits: row.hits, count: row.count },
      previous: { hits: row.previousHits, count: row.previousCount },
      detectedAt: row.detectedAt.toISOString(),
    }));
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  KriterionEvents,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
  assertIfMatch,
} from '@kriterion/core';
import { EvaluatorVersionsService } from '@kriterion/evaluators';

import type { SuiteVersionRequest } from './dto/suite-version.request.js';
import type { SuiteVersionResponse } from './dto/suite-version.response.js';
import { checkCases, withPinnedJudges } from './suite-cases.js';
import { SuiteVersionEntity } from './suite-version.entity.js';
import { SuiteVersionMapper } from './suite-version.mapper.js';
import {
  SuiteArchivedError,
  SuiteVersionInvalidError,
} from './suite.errors.js';
import { SuitesService } from './suites.service.js';

/** What an evaluation runs: a suite version's cases. */
export interface SuiteVersionToRun {
  suiteId: string;
  suiteVersionId: string;
  version: number;
  cases: ApiTypes.SuiteCase[];
}

/**
 * A suite's versions: immutable, numbered from 1 (the suite's row is
 * locked while numbering). Each `judge` check is pinned to an evaluator
 * version when the version is made, so every evaluation of it judges
 * alike.
 */
@Injectable()
export class SuiteVersionsService {
  constructor(
    @InjectRepository(SuiteVersionEntity)
    private readonly versions: Repository<SuiteVersionEntity>,
    private readonly mapper: SuiteVersionMapper,
    private readonly suites: SuitesService,
    private readonly evaluatorVersions: EvaluatorVersionsService,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    suiteId: string,
    dto: SuiteVersionRequest,
  ): Promise<SuiteVersionResponse> {
    const suite = await this.suites.lockForChange(organizationId, suiteId);
    assertIfMatch(suite.version, `Suite ${suiteId}`);
    const cases = await this.pinJudges(organizationId, dto.cases);
    const entity = this.mapper.toEntity(
      cases,
      { organizationId, suiteId },
      suite.latestVersion + 1,
      this.access.principal().sub,
      new Date(),
    );
    // TypeORM's insert types don't take jsonb columns typed as interfaces.
    await this.versions.insert(
      entity as Parameters<Repository<SuiteVersionEntity>['insert']>[0],
    );
    await this.events.emit({
      eventType: 'suite-version.created',
      aggregateId: suiteId,
      aggregateVersion: await this.suites.recordChange(suite, entity.version),
      organizationId,
      payload: {
        suiteId,
        suiteVersionId: entity.id,
        version: entity.version,
        cases: cases.length,
      },
    });

    return this.mapper.toResponse(entity);
  }

  async list(
    organizationId: string,
    suiteId: string,
    page: PageRequest,
  ): Promise<Page<SuiteVersionResponse>> {
    await this.suites.assertExists(organizationId, suiteId);
    const entities = await findPage(
      this.versions,
      { where: { suiteId }, sortBy: 'version', direction: 'DESC' },
      page,
    );

    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findByNumber(
    organizationId: string,
    suiteId: string,
    version: number,
  ): Promise<SuiteVersionResponse> {
    await this.suites.assertExists(organizationId, suiteId);
    return this.mapper.toResponse(await this.load(suiteId, version));
  }

  /** The latest version's cases (none before a first version). */
  async latestCases(
    organizationId: string,
    suiteId: string,
  ): Promise<ApiTypes.SuiteCase[]> {
    const suite = await this.suites.assertExists(organizationId, suiteId);
    if (suite.latestVersion === 0) return [];
    return (await this.load(suiteId, suite.latestVersion)).cases;
  }

  /**
   * The version an evaluation runs: the one numbered, else the latest, of
   * an active suite of the organization (404, `SUITE_ARCHIVED`; a suite
   * without versions is `SUITE_VERSION_INVALID`).
   */
  async forEvaluation(
    organizationId: string,
    suiteId: string,
    version?: number,
  ): Promise<SuiteVersionToRun> {
    const suite = await this.suites.assertExists(organizationId, suiteId);
    if (suite.status !== 'active') {
      throw new SuiteArchivedError(suiteId);
    }
    if (suite.latestVersion === 0) {
      throw new SuiteVersionInvalidError([
        `Suite ${suiteId} has no versions yet.`,
      ]);
    }
    const entity = await this.load(suiteId, version ?? suite.latestVersion);
    return {
      suiteId,
      suiteVersionId: entity.id,
      version: entity.version,
      cases: entity.cases,
    };
  }

  /**
   * Checks the cases (`checkCases`) and pins each `judge` check: to the
   * version it names, else its evaluator's published one. Every problem is
   * reported at once.
   */
  private async pinJudges(
    organizationId: string,
    cases: ApiTypes.SuiteCase[],
  ): Promise<ApiTypes.SuiteCase[]> {
    const { problems, judgeChecks } = checkCases(cases);
    const pins: Array<(typeof judgeChecks)[number] & { pinned: string }> = [];
    const answers = new Map<string, string | { problem: string }>();
    for (const check of judgeChecks) {
      const key = `${check.evaluatorId}:${check.evaluatorVersionId ?? ''}`;
      let answer = answers.get(key);
      if (!answer) {
        answer = await this.evaluatorVersions.versionToPin(
          organizationId,
          check.evaluatorId,
          check.evaluatorVersionId,
        );
        answers.set(key, answer);
      }
      if (typeof answer === 'string') {
        pins.push({ ...check, pinned: answer });
      } else {
        const suiteCase = cases[check.caseIndex];
        problems.push(
          `Case ${suiteCase.key}, criterion ${suiteCase.acceptanceCriteria[check.criterionIndex].key}: ${answer.problem}.`,
        );
      }
    }
    if (problems.length > 0) {
      throw new SuiteVersionInvalidError(problems);
    }
    return withPinnedJudges(cases, pins);
  }

  /** Scoped to the suite: another suite's version is a 404. */
  private async load(
    suiteId: string,
    version: number,
  ): Promise<SuiteVersionEntity> {
    const entity = await this.versions.findOneBy({ suiteId, version });
    if (!entity) {
      throw new NotFoundException(
        `Version ${version} of suite ${suiteId} not found`,
      );
    }
    return entity;
  }
}

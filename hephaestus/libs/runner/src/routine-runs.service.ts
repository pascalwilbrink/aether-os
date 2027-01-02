import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { type ApiTypes, DomainError, Transactional } from '@hephaestus/core';

import {
  RoutineRunEntity,
  type RoutineRunStatus,
} from './routine-run.entity.js';

export class RoutineRunClosedError extends DomainError {
  constructor() {
    super(
      'This run of the routine takes no report any more: it reported already, ended or was cancelled.',
      'ROUTINE_RUN_CLOSED',
    );
  }
}

/** A run recorded before it's started, with its one-time report token. */
export interface BegunRoutineRun {
  id: string;
  round: number;
  /** Only here: the row keeps its hash. */
  reportToken: string;
}

/** Where a run is, as the execution waiting for it sees it. */
export interface RoutineRunState {
  status: RoutineRunStatus;
  report: ApiTypes.RoutineReport | null;
}

/** Still waiting for a report. */
const OPEN: RoutineRunStatus[] = ['starting', 'running'];

/**
 * The runs of people's Claude Code routines (../docs/routines.md): recorded
 * before they're started, their sessions, and their reports, which can
 * arrive on any instance.
 */
@Injectable()
export class RoutineRunsService {
  constructor(
    @InjectRepository(RoutineRunEntity)
    private readonly runs: Repository<RoutineRunEntity>,
  ) {}

  /** The executions' runs, oldest first, for the executions list. */
  async ofExecutions(
    executionIds: string[],
  ): Promise<Map<string, ApiTypes.ExecutionRoutineRun[]>> {
    const runs = new Map<string, ApiTypes.ExecutionRoutineRun[]>();
    if (executionIds.length === 0) {
      return runs;
    }
    const rows = await this.runs.find({
      where: { executionId: In(executionIds) },
      select: {
        id: true,
        executionId: true,
        round: true,
        status: true,
        sessionUrl: true,
        createdAt: true,
        updatedAt: true,
      },
      order: { executionId: 'ASC', round: 'ASC' },
    });
    for (const row of rows) {
      const list = runs.get(row.executionId) ?? [];
      list.push({
        round: row.round,
        status: row.status,
        sessionUrl: row.sessionUrl,
        startedAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      });
      runs.set(row.executionId, list);
    }
    return runs;
  }

  /** Records the execution's next run, before it's started. */
  @Transactional()
  async begin(run: {
    organizationId: string;
    taskId: string;
    executionId: string;
    routineId: string;
    baseSha: string | null;
    /** The files it may download (`inputOf`). */
    inputFileIds?: string[];
  }): Promise<BegunRoutineRun> {
    const last = await this.runs.maximum('round', {
      executionId: run.executionId,
    });
    const reportToken = randomBytes(32).toString('base64url');
    const now = new Date();
    const entity: RoutineRunEntity = {
      id: uuidv7(),
      ...run,
      inputFileIds: run.inputFileIds ?? [],
      round: (last ?? 0) + 1,
      status: 'starting',
      reportTokenHash: hashOf(reportToken),
      sessionId: null,
      sessionUrl: null,
      report: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.runs.insert(entity);
    return { id: entity.id, round: entity.round, reportToken };
  }

  /** How many times the routine was started since then (Anthropic's hourly limit). */
  startsSince(routineId: string, since: Date): Promise<number> {
    return this.runs.countBy({ routineId, createdAt: MoreThan(since) });
  }

  async started(
    id: string,
    session: { sessionId: string; sessionUrl: string },
  ) {
    await this.runs.update(
      { id, status: In(OPEN) },
      { ...session, status: 'running', updatedAt: new Date() },
    );
  }

  /** Ends a run that's still open: it failed to start, was stopped, or timed out. */
  async close(id: string, status: 'failed' | 'cancelled'): Promise<void> {
    await this.runs.update(
      { id, status: In(OPEN) },
      { status, updatedAt: new Date() },
    );
  }

  async state(id: string): Promise<RoutineRunState> {
    const run = await this.runs.findOneByOrFail({ id });
    return { status: run.status, report: run.report };
  }

  /**
   * The run's report through its callback, with the one-time token: an
   * unknown run or a wrong token is a 401 alike; a run that reported, ended
   * or was cancelled is `ROUTINE_RUN_CLOSED`.
   */
  @Transactional()
  async report(
    id: string,
    token: string | undefined,
    report: ApiTypes.RoutineReport,
  ): Promise<void> {
    const run = await this.runs.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!run || !token || !sameHash(run.reportTokenHash, hashOf(token))) {
      throw new UnauthorizedException('Not a report token of this run');
    }
    if (!OPEN.includes(run.status)) {
      throw new RoutineRunClosedError();
    }
    await this.runs.update(
      { id },
      { report, status: 'reported', updatedAt: new Date() },
    );
  }

  /**
   * The task behind one of a run's input files, for its download: the
   * run's report token, the run still open, and a file it was given (else
   * a 404 like any other file).
   */
  async inputOf(
    id: string,
    token: string | undefined,
    fileId: string,
  ): Promise<{ taskId: string }> {
    const run = await this.runs.findOneBy({ id });
    if (!run || !token || !sameHash(run.reportTokenHash, hashOf(token))) {
      throw new UnauthorizedException('Not a report token of this run');
    }
    if (!OPEN.includes(run.status)) {
      throw new RoutineRunClosedError();
    }
    if (!run.inputFileIds.includes(fileId)) {
      throw new NotFoundException(
        `File ${fileId} isn't one of this run's inputs`,
      );
    }
    return { taskId: run.taskId };
  }

  /** The run's report found on the task's branch; false when it had closed. */
  async reportFromBranch(
    id: string,
    report: ApiTypes.RoutineReport,
  ): Promise<boolean> {
    const result = await this.runs.update(
      { id, status: In(OPEN) },
      { report, status: 'reported', updatedAt: new Date() },
    );
    return (result.affected ?? 0) > 0;
  }
}

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
